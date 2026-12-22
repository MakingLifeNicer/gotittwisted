/*! © 2026 Got It Twisted. All rights reserved. gotittwisted.com/copyright/ */
/* Networks the page knows about. The lock maker has the same address on every one of them. The page checks the code
   there before it lets anyone lock, so a network where nobody has put it yet simply says so. Coin addresses were
   read from each network on 2026-12-21 (symbol and decimals checked). `most` is the largest amount the page takes. */
/* Numbers of the networks where the lock is, checked byte by byte. Empty means: not open yet. */
window.OPEN = [];
window.CHAINS = {
 "1": {name: "Ethereum", coin: "ETH", decimals: 18, most: 0.3, explorer: "https://etherscan.io",
  tokens: [
   {symbol: "USDT", address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", decimals: 6, freeze: true, most: 500},
   {symbol: "USDC", address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6, freeze: true, most: 500}]},
 "56": {name: "BNB Chain", coin: "BNB", decimals: 18, most: 1, explorer: "https://bscscan.com",
  tokens: [
   {symbol: "USDT", address: "0x55d398326f99059fF775485246999027B3197955", decimals: 18, freeze: true, most: 500},
   {symbol: "USDC", address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", decimals: 18, freeze: true, most: 500}]},
 "8453": {name: "Base", coin: "ETH", decimals: 18, most: 0.3, explorer: "https://basescan.org",
  tokens: [
   {symbol: "USDC", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6, freeze: true, most: 500}]},
 "42161": {name: "Arbitrum One", coin: "ETH", decimals: 18, most: 0.3, explorer: "https://arbiscan.io",
  tokens: [
   {symbol: "USDT", address: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", decimals: 6, freeze: true, most: 500},
   {symbol: "USDC", address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", decimals: 6, freeze: true, most: 500}]},
 "137": {name: "Polygon", coin: "POL", decimals: 18, most: 5000, explorer: "https://polygonscan.com",
  tokens: [
   {symbol: "USDT", address: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F", decimals: 6, freeze: true, most: 500},
   {symbol: "USDC", address: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", decimals: 6, freeze: true, most: 500}]}
};
