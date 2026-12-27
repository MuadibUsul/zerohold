// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface ISubscriptionSanctionsList {
    function isSanctioned(address addr) external view returns (bool);
}

/// @title ZeroholdSubscriptionRouter
/// @notice Immutable, zero-admin, permissionless open-keeper recurring billing router.
///         Contains zero privileged relayer or admin roles: any external EOA or decentralized
///         automation network can trigger settlement strictly when subscriber-signed EIP-712
///         time-lock and spend-cap invariants pass. Subscribers retain unconditional on-chain
///         single-mandate and all-mandate revocation at all times.
contract ZeroholdSubscriptionRouter is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_FEE_BPS = 100; // Hard cap: 1.00%
    uint256 public constant BPS_DENOMINATOR = 10_000;

    bytes32 public constant MANDATE_TYPEHASH = keccak256(
        "SubscriptionMandate(address subscriber,address merchant,address token,uint256 maxAmountPerPeriod,uint256 periodSeconds,uint256 startTimestamp,uint256 expiryTimestamp,uint256 feeBps,address feeRecipient,uint256 nonce)"
    );

    address public immutable sanctionsOracle;

    /// @notice Keyed by (subscriber => mandateHash => revoked) so third parties can never revoke another user's mandate.
    mapping(address => mapping(bytes32 => bool)) public revokedMandates;
    /// @notice Monotonic per-subscriber floor nonce enabling 1-click cancelAllMandates().
    mapping(address => uint256) public subscriberMinNonce;
    /// @notice Keyed by EIP-712 mandateHash (which binds subscriber, merchant, token, caps, and nonce).
    mapping(bytes32 => uint256) public nextChargeTimestamp;

    struct SubscriptionMandate {
        address subscriber;
        address merchant;
        address token;
        uint256 maxAmountPerPeriod;
        uint256 periodSeconds;
        uint256 startTimestamp;
        uint256 expiryTimestamp;
        uint256 feeBps;
        address feeRecipient;
        uint256 nonce;
    }

    event SubscriptionCharged(
        bytes32 indexed mandateHash,
        address indexed subscriber,
        address indexed merchant,
        address executor,
        address token,
        uint256 merchantNetAmount,
        uint256 feeAmount,
        uint256 nextAllowedTimestamp
    );

    event MandateRevoked(bytes32 indexed mandateHash, address indexed subscriber);
    event AllMandatesCanceled(address indexed subscriber, uint256 newMinNonce);

    error MandateNotStarted();
    error MandateExpired();
    error MandateIsRevoked();
    error MandateNonceInvalidated();
    error PeriodNotElapsed();
    error AmountExceedsMandateCap();
    error FeeExceedsProtocolCap();
    error InvalidSubscriberSignature();
    error InvalidParameters();
    error DeflationaryTokenUnsupported();
    error SanctionedAddress();

    constructor(address _sanctionsOracle) EIP712("ZeroholdSubscriptionRouter", "1") {
        sanctionsOracle = _sanctionsOracle;
    }

    /// @notice Deterministic EIP-712 struct hash identifying a specific SubscriptionMandate.
    function hashMandate(SubscriptionMandate calldata mandate) public pure returns (bytes32) {
        return keccak256(
            abi.encode(
                MANDATE_TYPEHASH,
                mandate.subscriber,
                mandate.merchant,
                mandate.token,
                mandate.maxAmountPerPeriod,
                mandate.periodSeconds,
                mandate.startTimestamp,
                mandate.expiryTimestamp,
                mandate.feeBps,
                mandate.feeRecipient,
                mandate.nonce
            )
        );
    }

    /// @notice Subscriber can unilaterally revoke any specific recurring mandate on-chain at any time.
    function revokeMandate(bytes32 mandateHash) external {
        revokedMandates[msg.sender][mandateHash] = true;
        emit MandateRevoked(mandateHash, msg.sender);
    }

    /// @notice Subscriber can unconditionally invalidate all mandates signed below the incremented floor nonce.
    function cancelAllMandates() external returns (uint256 newMinNonce) {
        newMinNonce = ++subscriberMinNonce[msg.sender];
        emit AllMandatesCanceled(msg.sender, newMinNonce);
    }

    /// @notice Permissionless open-keeper settlement entrypoint. Callable by any external EOA,
    ///         merchant self-executor, or decentralized keeper network strictly when all
    ///         subscriber-signed EIP-712 (EOA ECDSA or ERC-1271 Smart Account / Safe Multisig) invariants hold.
    function executeSubscriptionCharge(
        SubscriptionMandate calldata mandate,
        bytes calldata subscriberSignature,
        uint256 amount
    ) external nonReentrant {
        _executeSingleCharge(mandate, subscriberSignature, amount);
    }

    /// @notice Batch open-keeper settlement entrypoint clearing multiple recurring mandates in a single block
    ///         while upholding zero-custody balance invariants and universal EOA + ERC-1271 verification.
    function executeBatchSubscriptionCharges(
        SubscriptionMandate[] calldata mandates,
        bytes[] calldata subscriberSignatures,
        uint256[] calldata amounts
    ) external nonReentrant {
        uint256 len = mandates.length;
        if (len == 0 || len != subscriberSignatures.length || len != amounts.length) {
            revert InvalidParameters();
        }
        for (uint256 i = 0; i < len; ++i) {
            _executeSingleCharge(mandates[i], subscriberSignatures[i], amounts[i]);
        }
    }

    function _executeSingleCharge(
        SubscriptionMandate calldata mandate,
        bytes calldata subscriberSignature,
        uint256 amount
    ) internal {
        if (
            mandate.merchant == address(0) ||
            mandate.subscriber == address(0) ||
            mandate.token == address(0) ||
            mandate.periodSeconds < 3600
        ) {
            revert InvalidParameters();
        }
        if (mandate.feeBps > MAX_FEE_BPS) revert FeeExceedsProtocolCap();
        if (mandate.feeBps > 0 && mandate.feeRecipient == address(0)) revert InvalidParameters();
        if (amount == 0 || amount > mandate.maxAmountPerPeriod) revert AmountExceedsMandateCap();
        if (block.timestamp < mandate.startTimestamp) revert MandateNotStarted();
        if (block.timestamp > mandate.expiryTimestamp) revert MandateExpired();

        if (sanctionsOracle != address(0)) {
            ISubscriptionSanctionsList oracle = ISubscriptionSanctionsList(sanctionsOracle);
            if (
                oracle.isSanctioned(msg.sender) ||
                oracle.isSanctioned(mandate.subscriber) ||
                oracle.isSanctioned(mandate.merchant) ||
                (mandate.feeBps > 0 && oracle.isSanctioned(mandate.feeRecipient))
            ) {
                revert SanctionedAddress();
            }
        }

        bytes32 mandateHash = hashMandate(mandate);
        if (revokedMandates[mandate.subscriber][mandateHash]) revert MandateIsRevoked();
        if (mandate.nonce < subscriberMinNonce[mandate.subscriber]) revert MandateNonceInvalidated();
        if (block.timestamp < nextChargeTimestamp[mandateHash]) revert PeriodNotElapsed();

        bytes32 digest = _hashTypedDataV4(mandateHash);
        // Supports both standard EOA ECDSA signatures AND ERC-1271 Smart Accounts (Safe Multisig / ERC-4337 / EIP-7702 Passkeys)
        if (!SignatureChecker.isValidSignatureNow(mandate.subscriber, digest, subscriberSignature)) {
            revert InvalidSubscriberSignature();
        }

        uint256 nextAllowed = block.timestamp + mandate.periodSeconds;
        nextChargeTimestamp[mandateHash] = nextAllowed;

        uint256 feeAmount = (amount * mandate.feeBps) / BPS_DENOMINATOR;
        uint256 merchantNet = amount - feeAmount;

        IERC20 token = IERC20(mandate.token);
        uint256 merchantBefore = token.balanceOf(mandate.merchant);

        token.safeTransferFrom(mandate.subscriber, mandate.merchant, merchantNet);
        if (feeAmount > 0) {
            token.safeTransferFrom(mandate.subscriber, mandate.feeRecipient, feeAmount);
        }

        if (token.balanceOf(mandate.merchant) - merchantBefore != merchantNet) {
            revert DeflationaryTokenUnsupported();
        }

        emit SubscriptionCharged(
            mandateHash,
            mandate.subscriber,
            mandate.merchant,
            msg.sender,
            mandate.token,
            merchantNet,
            feeAmount,
            nextAllowed
        );
    }
}
