// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ZeroholdRouter} from "../src/ZeroholdRouter.sol";
import {MockUSDCWithPermit, MockDeflationaryToken} from "../src/mocks/MockTokens.sol";

/// @notice Standalone Solidity invariant harness (also executable via Foundry `forge test`)
contract ZeroholdRouterHarnessTest {
    function assertZeroBalanceInvariant(
        ZeroholdRouter router,
        MockUSDCWithPermit token
    ) external view returns (bool) {
        return token.balanceOf(address(router)) == 0 && address(router).balance == 0;
    }
}
