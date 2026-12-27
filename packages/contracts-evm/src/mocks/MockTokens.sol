// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

contract MockUSDCWithPermit is ERC20, ERC20Permit {
    uint8 private immutable _decimals;

    constructor(string memory name_, string memory symbol_, uint8 decimals_)
        ERC20(name_, symbol_)
        ERC20Permit(name_)
    {
        _decimals = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract MockDeflationaryToken is ERC20 {
    constructor() ERC20("TaxToken", "TAX") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 tax = value / 100; // 1% transfer tax
            super._update(from, address(0xdead), tax);
            super._update(from, to, value - tax);
        } else {
            super._update(from, to, value);
        }
    }
}

contract MockSanctionsOracle {
    mapping(address => bool) private _sanctioned;

    function setSanctioned(address subject, bool flagged) external {
        _sanctioned[subject] = flagged;
    }

    function isSanctioned(address subject) external view returns (bool) {
        return _sanctioned[subject];
    }
}

/// @notice Minimal ERC-1271 Smart Account / Enterprise Safe Multisig mock for verifying
///         Passkey / Smart Wallet / Treasury Multisig mandates and quote signers.
contract MockERC1271SmartWallet {
    bytes4 internal constant MAGICVALUE = 0x1626ba7e;
    address public ownerSigner;

    constructor(address _ownerSigner) {
        ownerSigner = _ownerSigner;
    }

    function approveToken(address token, address spender, uint256 amount) external {
        ERC20(token).approve(spender, amount);
    }

    function callTarget(address target, bytes calldata data) external returns (bytes memory) {
        (bool ok, bytes memory ret) = target.call(data);
        require(ok, "SmartWallet call failed");
        return ret;
    }

    function isValidSignature(bytes32 hash, bytes memory signature) external view returns (bytes4) {
        if (signature.length != 65) return 0xffffffff;
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := mload(add(signature, 0x20))
            s := mload(add(signature, 0x40))
            v := byte(0, mload(add(signature, 0x60)))
        }
        address recovered = ecrecover(hash, v, r, s);
        return recovered == ownerSigner ? MAGICVALUE : bytes4(0xffffffff);
    }
}
