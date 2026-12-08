// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ZeroholdRouter} from "../src/ZeroholdRouter.sol";
import {ZeroholdSubscriptionRouter} from "../src/ZeroholdSubscriptionRouter.sol";

/// @notice Foundry-compatible deployment blueprint for Base (8453) & Arbitrum One (42161)
/// Usage: forge create src/ZeroholdRouter.sol:ZeroholdRouter --constructor-args $QUOTE_SIGNER $FEE_COLD_WALLET --verify
library DeployZeroholdConfig {
    uint256 internal constant BASE_CHAIN_ID = 8453;
    uint256 internal constant ARBITRUM_CHAIN_ID = 42161;

    function deployCore(address quoteSigner, address feeColdWallet)
        internal
        returns (ZeroholdRouter router, ZeroholdSubscriptionRouter subRouter)
    {
        router = new ZeroholdRouter(quoteSigner, feeColdWallet);
        subRouter = new ZeroholdSubscriptionRouter(quoteSigner, feeColdWallet);
    }
}
