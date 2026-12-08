// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title ZeroholdSubscriptionRouter
/// @notice Phase 3 Non-Custodial SaaS Recurring Billing Router with per-period spend cap,
///         period time-lock, zero-balance atomic split, and 1-click on-chain subscriber revocation.
contract ZeroholdSubscriptionRouter is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_FEE_BPS = 200;
    uint256 public constant BPS_DENOMINATOR = 10_000;

    bytes32 public constant MANDATE_TYPEHASH = keccak256(
        "SubscriptionMandate(bytes32 mandateId,address subscriber,address merchant,address token,uint256 maxAmountPerPeriod,uint256 periodSeconds,uint256 expiry)"
    );

    address public immutable relayerSigner;
    address public immutable feeRecipient;

    mapping(bytes32 => bool) public revokedMandates;
    mapping(bytes32 => uint256) public nextChargeAllowedAt;

    struct SubscriptionMandate {
        bytes32 mandateId;
        address subscriber;
        address merchant;
        address token;
        uint256 maxAmountPerPeriod;
        uint256 periodSeconds;
        uint256 expiry;
    }

    event SubscriptionCharged(
        bytes32 indexed mandateId,
        address indexed subscriber,
        address indexed merchant,
        address token,
        uint256 merchantNetAmount,
        uint256 feeAmount,
        uint256 nextAllowedTimestamp
    );

    event MandateRevoked(bytes32 indexed mandateId, address indexed subscriber);

    error MandateExpired();
    error MandateIsRevoked();
    error PeriodNotElapsed();
    error AmountExceedsMandateCap();
    error FeeExceedsProtocolCap();
    error InvalidSubscriberSignature();
    error UnauthorizedCaller();
    error InvalidParameters();

    constructor(address _relayerSigner, address _feeRecipient) EIP712("ZeroholdSubscriptionRouter", "1") {
        if (_relayerSigner == address(0) || _feeRecipient == address(0)) revert InvalidParameters();
        relayerSigner = _relayerSigner;
        feeRecipient = _feeRecipient;
    }

    /// @notice Subscriber can unilaterally revoke any recurring mandate on-chain in 1 click.
    function revokeMandate(bytes32 mandateId) external {
        revokedMandates[mandateId] = true;
        emit MandateRevoked(mandateId, msg.sender);
    }

    /// @notice Executes bounded periodic pull straight from subscriber to merchant + fee wallet.
    function chargeSubscription(
        SubscriptionMandate calldata mandate,
        bytes calldata subscriberSignature,
        uint256 chargeAmount,
        uint256 feeAmount
    ) external nonReentrant {
        if (msg.sender != relayerSigner && msg.sender != mandate.merchant) revert UnauthorizedCaller();
        if (block.timestamp > mandate.expiry) revert MandateExpired();
        if (revokedMandates[mandate.mandateId]) revert MandateIsRevoked();
        if (chargeAmount == 0 || chargeAmount > mandate.maxAmountPerPeriod) revert AmountExceedsMandateCap();
        if (mandate.merchant == address(0) || mandate.periodSeconds < 3600) revert InvalidParameters();
        if (feeAmount * BPS_DENOMINATOR > chargeAmount * MAX_FEE_BPS) revert FeeExceedsProtocolCap();
        if (block.timestamp < nextChargeAllowedAt[mandate.mandateId]) revert PeriodNotElapsed();

        bytes32 structHash = keccak256(
            abi.encode(
                MANDATE_TYPEHASH,
                mandate.mandateId,
                mandate.subscriber,
                mandate.merchant,
                mandate.token,
                mandate.maxAmountPerPeriod,
                mandate.periodSeconds,
                mandate.expiry
            )
        );
        address recovered = ECDSA.recover(_hashTypedDataV4(structHash), subscriberSignature);
        if (recovered != mandate.subscriber) revert InvalidSubscriberSignature();

        uint256 nextAllowed = block.timestamp + mandate.periodSeconds;
        nextChargeAllowedAt[mandate.mandateId] = nextAllowed;

        uint256 merchantNet = chargeAmount - feeAmount;
        IERC20 token = IERC20(mandate.token);
        token.safeTransferFrom(mandate.subscriber, mandate.merchant, merchantNet);
        if (feeAmount > 0) {
            token.safeTransferFrom(mandate.subscriber, feeRecipient, feeAmount);
        }

        emit SubscriptionCharged(
            mandate.mandateId,
            mandate.subscriber,
            mandate.merchant,
            mandate.token,
            merchantNet,
            feeAmount,
            nextAllowed
        );
    }
}
