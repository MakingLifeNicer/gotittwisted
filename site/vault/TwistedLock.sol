// SPDX-License-Identifier: UNLICENSED
// (c) 2026 Got It Twisted. All rights reserved. gotittwisted.com/copyright/
// You may read and check this code, use the locks, and put these exact bytes on any network.
// Anything else, such as using this code or a changed version in another product, needs our written yes.
pragma solidity 0.8.28;

/// @title TwistedLock
/// @notice One lock, holding one person's money, in a contract of its own. Before the date it cannot
///         send anything to anyone: every way out is behind the clock. After the date everything in it
///         can go to one address only, the one fixed when it was made. No owner, no fee, no upgrade.
/// @dev    Money comes in as a plain transfer to this address. There is nothing to approve. The lock
///         keeps no record of amounts: what it holds is what it holds, so a token that takes a fee,
///         grows or shrinks can only ever affect the lock it is in.
contract TwistedLock {
    /// @notice The latest the last payment may ever fall, counted from when the lock was made.
    uint256 public constant MAX_LOCK = 1826 days;
    uint256 public constant MIN_EVERY = 1 days;

    /// @notice Who is paid. Also the only one who may move the date, and only to later.
    address public immutable to;
    /// @notice What the payments are made in; address(0) is the network's own coin.
    address public immutable asset;
    /// @notice Seconds between payments; 0 when everything is paid at once.
    uint32 public immutable every;
    /// @notice No payment can be moved past this moment.
    uint64 public immutable latest;

    /// @notice When the next payment is due.
    uint64 public next;
    /// @notice Payments still to come; 0 when all are made.
    uint32 public partsLeft;

    event Released(address indexed asset, uint256 amount, uint32 partsLeft);
    event Delayed(uint64 next);

    error NotYet(uint256 until);
    error Nothing();
    error NotYours();
    error BadTerms();
    error Refused();

    constructor(address to_, address asset_, uint64 first, uint32 every_, uint32 parts) payable {
        if (to_ == address(0) || to_ == address(this) || to_ == asset_) revert BadTerms();
        if (asset_ != address(0) && msg.value != 0) revert BadTerms();
        if (parts == 0 || (every_ == 0 ? parts != 1 : every_ < MIN_EVERY)) revert BadTerms();
        uint256 limit = block.timestamp + MAX_LOCK;
        if (uint256(first) + uint256(parts - 1) * every_ > limit) revert BadTerms();
        if (asset_ == address(0)) {
            // An empty payment now, so money is never put away for an address that can't take it.
            (bool ok,) = to_.call("");
            if (!ok) revert Refused();
        }
        to = to_;
        asset = asset_;
        every = every_;
        latest = uint64(limit);
        next = first;
        partsLeft = parts;
    }

    receive() external payable {}

    /// @notice When the last payment is due.
    function ends() public view returns (uint256) {
        uint256 p = partsLeft;
        return p == 0 ? next : uint256(next) + (p - 1) * every;
    }

    /// @notice Pay out what is due. Anyone may call this; the money goes to `to` whoever calls.
    ///         For any other coin that landed here, everything goes to `to` once the last date passes.
    function release(address what) external returns (uint256 amount) {
        uint256 n = next;
        uint256 p = partsLeft;
        if (what != asset) {
            if (block.timestamp < ends()) revert NotYet(ends());
            amount = _balance(what);
        } else {
            if (block.timestamp < n) revert NotYet(n);
            uint256 due = p;
            if (p > 1) {
                due = 1 + (block.timestamp - n) / every;
                if (due > p) due = p;
            }
            amount = _balance(what);
            if (due != p) amount = amount * due / p;
            partsLeft = uint32(p - due);
            // After the last payment `next` stays in the past, so anything that arrives later can go straight out.
            if (due != p) next = uint64(n + due * every);
        }
        if (amount == 0) revert Nothing();
        emit Released(what, amount, partsLeft);
        _send(what, amount);
    }

    /// @notice Move the next payment, and every one after it, later. Never earlier, never past `latest`.
    function delay(uint64 newNext) external {
        if (msg.sender != to) revert NotYours();
        uint256 p = partsLeft;
        if (p == 0 || newNext <= next || uint256(newNext) + (p - 1) * every > latest) revert BadTerms();
        next = newNext;
        emit Delayed(newNext);
    }

    function _balance(address what) private view returns (uint256) {
        if (what == address(0)) return address(this).balance;
        (bool ok, bytes memory r) = what.staticcall(abi.encodeWithSelector(0x70a08231, address(this))); // balanceOf
        if (!ok || r.length < 32) revert Refused();
        return abi.decode(r, (uint256));
    }

    /// @dev If the payment is refused everything is undone, and it can be tried again.
    function _send(address what, uint256 amount) private {
        bool ok;
        if (what == address(0)) {
            address t = to;
            assembly ("memory-safe") {
                ok := call(gas(), t, amount, 0, 0, 0, 0) // the answer is not copied
            }
        } else {
            bytes memory r;
            (ok, r) = what.call(abi.encodeWithSelector(0xa9059cbb, to, amount)); // transfer
            ok = ok && (r.length == 0 || (r.length >= 32 && abi.decode(r, (uint256)) == 1));
        }
        if (!ok) revert Refused();
    }
}

/// @title TwistedLockMaker
/// @notice Makes locks and remembers where they are. It never holds money and has no power over a lock.
/// @dev    A lock's address is worked out from its terms, its maker and a number the maker picks. So the
///         address is known before the lock exists, and no other terms can ever sit at that address, even
///         if the network drops and re-orders blocks.
contract TwistedLockMaker {
    mapping(address => address[]) private _madeBy;
    mapping(address => address[]) private _paying;

    event Made(address indexed lock, address indexed by, address indexed to, address asset, uint64 first, uint32 every, uint32 parts, uint96 number);

    /// @notice Make a lock. Send the network's own coin along with this call, or send a token to the
    ///         lock's address afterwards. `number` is any number you haven't used with the same terms.
    function make(address to, address asset, uint64 first, uint32 every, uint32 parts, uint96 number)
        external
        payable
        returns (address lock)
    {
        lock = address(new TwistedLock{value: msg.value, salt: _salt(msg.sender, number)}(to, asset, first, every, parts));
        _madeBy[msg.sender].push(lock);
        if (msg.sender != to) _paying[to].push(lock); // your own locks are only in the first list
        emit Made(lock, msg.sender, to, asset, first, every, parts, number);
    }

    /// @notice Where `make` with these terms puts the lock.
    function where(address by, address to, address asset, uint64 first, uint32 every, uint32 parts, uint96 number)
        external
        view
        returns (address)
    {
        bytes32 code = keccak256(abi.encodePacked(type(TwistedLock).creationCode, abi.encode(to, asset, first, every, parts)));
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), _salt(by, number), code)))));
    }

    /// @notice Locks that `who` made. Nobody else can add to this list.
    function madeBy(address who, uint256 start, uint256 max) external view returns (address[] memory) {
        return _page(_madeBy[who], start, max);
    }

    /// @notice Locks that pay `who` and were made by someone else. Strangers can add to this list.
    function paying(address who, uint256 start, uint256 max) external view returns (address[] memory) {
        return _page(_paying[who], start, max);
    }

    function counts(address who) external view returns (uint256 made, uint256 fromOthers) {
        return (_madeBy[who].length, _paying[who].length);
    }

    /// @notice A lock's terms and where it stands, in one read.
    function look(TwistedLock lock)
        external
        view
        returns (address to, address asset, uint32 every, uint32 partsLeft, uint64 next, uint256 ends, uint64 latest)
    {
        return (lock.to(), lock.asset(), lock.every(), lock.partsLeft(), lock.next(), lock.ends(), lock.latest());
    }

    function _page(address[] storage all, uint256 start, uint256 max) private view returns (address[] memory out) {
        uint256 n = all.length;
        if (start >= n) return out;
        if (max > n - start) max = n - start;
        out = new address[](max);
        for (uint256 i; i < max; ++i) out[i] = all[start + i];
    }

    function _salt(address by, uint96 number) private pure returns (bytes32) {
        return bytes32(uint256(uint160(by)) << 96 | number);
    }
}
