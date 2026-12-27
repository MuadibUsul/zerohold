// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface ISanctionsList {
    function isSanctioned(address addr) external view returns (bool);
}

/// @title ZeroholdRouter
/// @notice Zero-balance, zero-admin immutable non-custodial payment router with EIP-712 quote verification,
///         optional on-chain sanctions oracle screening, SAAS_DIRECT (0-fee) support, and try/catch EIP-2612
///         Permit mempool front-running DoS immunity.
contract ZeroholdRouter is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_FEE_BPS = 100; // Protocol hard cap: optional split fee can NEVER exceed 1.00%
    uint256 public constant BPS_DENOMINATOR = 10_000;

    bytes32 public constant ORDER_QUOTE_TYPEHASH = keccak256(
        "OrderQuote(bytes32 sessionId,address merchant,address token,uint256 totalAmount,uint256 feeAmount,uint256 deadline)"
    );

    address public immutable quoteSigner;
    address public immutable feeRecipient;
    address public immutable sanctionsOracle;

    mapping(bytes32 => bool) public settledSessions;

    struct OrderQuote {
        bytes32 sessionId;
        address merchant;
        address token;
        uint256 totalAmount;
        uint256 feeAmount;
        uint256 deadline;
    }

    struct PermitInput {
        uint256 deadline;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    event SessionPaid(
        bytes32 indexed sessionId,
        address indexed merchant,
        address indexed token,
        address payer,
        uint256 merchantNetAmount,
        uint256 platformFeeAmount
    );

    error QuoteExpired();
    error SessionAlreadySettled();
    error InvalidRecipient();
    error FeeExceedsProtocolCap();
    error InvalidQuoteSignature();
    error DeflationaryTokenUnsupported();
    error SanctionedAddress();

    constructor(
        address _quoteSigner,
        address _feeRecipient,
        address _sanctionsOracle
    ) EIP712("ZeroholdRouter", "1") {
        if (_quoteSigner == address(0)) revert InvalidRecipient();
        quoteSigner = _quoteSigner;
        feeRecipient = _feeRecipient;
        sanctionsOracle = _sanctionsOracle;
    }

    /// @notice Standard payment entrypoint (requires prior ERC20 approve)
    function payOrder(OrderQuote calldata quote, bytes calldata quoteSignature) external nonReentrant {
        _settle(quote, quoteSignature);
    }

    /// @notice Single-step approval-free payment entrypoint (supports USDC & EIP-2612 tokens)
    function payOrderWithPermit(
        OrderQuote calldata quote,
        bytes calldata quoteSignature,
        PermitInput calldata permitSig
    ) external nonReentrant {
        // Wrap permit in try/catch to defeat Mempool permit front-running DoS where an attacker
        // broadcasts the user's permit ahead of time to consume their permit nonce.
        try IERC20Permit(quote.token).permit(
            msg.sender,
            address(this),
            quote.totalAmount,
            permitSig.deadline,
            permitSig.v,
            permitSig.r,
            permitSig.s
        ) {} catch {}

        _settle(quote, quoteSignature);
    }

    function _settle(OrderQuote calldata quote, bytes calldata quoteSignature) internal {
        if (block.timestamp > quote.deadline) revert QuoteExpired();
        if (settledSessions[quote.sessionId]) revert SessionAlreadySettled();
        if (quote.merchant == address(0) || quote.totalAmount == 0) revert InvalidRecipient();
        if (quote.feeAmount > 0 && feeRecipient == address(0)) revert InvalidRecipient();
        if (quote.feeAmount * BPS_DENOMINATOR > quote.totalAmount * MAX_FEE_BPS) {
            revert FeeExceedsProtocolCap();
        }

        if (sanctionsOracle != address(0)) {
            ISanctionsList oracle = ISanctionsList(sanctionsOracle);
            if (oracle.isSanctioned(msg.sender) || oracle.isSanctioned(quote.merchant)) {
                revert SanctionedAddress();
            }
        }

        bytes32 structHash = keccak256(
            abi.encode(
                ORDER_QUOTE_TYPEHASH,
                quote.sessionId,
                quote.merchant,
                quote.token,
                quote.totalAmount,
                quote.feeAmount,
                quote.deadline
            )
        );
        bytes32 digest = _hashTypedDataV4(structHash);
        // Universal EOA + ERC-1271 Smart Account / HSM Threshold Multisig signature verification
        if (!SignatureChecker.isValidSignatureNow(quoteSigner, digest, quoteSignature)) {
            revert InvalidQuoteSignature();
        }

        settledSessions[quote.sessionId] = true;
        uint256 merchantAmount = quote.totalAmount - quote.feeAmount;

        IERC20 token = IERC20(quote.token);
        uint256 merchantBefore = token.balanceOf(quote.merchant);

        // Direct atomic transfer: in SAAS_DIRECT mode (feeAmount == 0), 100% flows Payer -> Merchant
        // with zero protocol fee leg; this contract never holds 1 wei of user funds.
        token.safeTransferFrom(msg.sender, quote.merchant, merchantAmount);
        if (quote.feeAmount > 0) {
            token.safeTransferFrom(msg.sender, feeRecipient, quote.feeAmount);
        }

        if (token.balanceOf(quote.merchant) - merchantBefore != merchantAmount) {
            revert DeflationaryTokenUnsupported();
        }

        emit SessionPaid(
            quote.sessionId,
            quote.merchant,
            quote.token,
            msg.sender,
            merchantAmount,
            quote.feeAmount
        );
    }
}
