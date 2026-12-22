// SPDX-License-Identifier: UNLICENSED
// (c) 2026 Got It Twisted. All rights reserved. gotittwisted.com/copyright/
// You may read and check this code, use the lock, and put these exact bytes on any network.
// Anything else, such as using this code or a changed version in another product, needs our written yes.
pragma solidity 0.8.28;

/// @title TwistedVault
/// @notice Put money away until a date you choose. Nobody can open a lock early: not the person who
///         made it, not the person it pays, not the people who wrote this code. There is no owner,
///         no admin, no fee, no upgrade, no pause and no way to move a lock's money anywhere but to
///         the recipient fixed when the lock was made.
/// @dev    Two kinds of lock share one shape:
///         - one date:   `parts == 1`, `every == 0`; everything is paid at `first`.
///         - allowance:  `parts` equal parts, the first at `first`, then one every `every` seconds.
///         Rounding always goes down on early parts; the last part takes what is left.
contract TwistedVault {
    /// @notice The latest any part of a lock may fall, counted from the moment the lock was made.
    ///         Five years of 365 days plus one leap day. Lengthening can never pass it.
    uint256 public constant MAX_LOCK = 1826 days;
    /// @notice The shortest gap between allowance parts.
    uint256 public constant MIN_EVERY = 1 days;
    /// @notice The most parts one lock may have (one a day for the whole ceiling, plus the first).
    uint256 public constant MAX_PARTS = 1827;

    struct Lock {
        address token; //      address(0) means the chain's own coin
        uint64 next; //        when the next part is due (unix seconds)
        uint32 every; //       seconds between parts; 0 for a one-date lock
        address recipient; //  fixed at creation, never changes
        uint32 partsLeft; //   parts not yet released; 0 once the lock is finished
        address locker; //     who made the lock; the only one who may lengthen it
        uint64 created; //     when the lock was made; the ceiling counts from here
        uint128 left; //       money still in the lock
        uint128 paid; //       money already released to the recipient
    }

    /// @notice Number of locks ever made. Lock ids run from 1 to `count`.
    uint256 public count;

    mapping(uint256 => Lock) private _locks;
    mapping(address => uint256[]) private _byLocker;
    mapping(address => uint256[]) private _byRecipient;
    uint256 private _guard = 1;

    event Locked(
        uint256 indexed id,
        address indexed locker,
        address indexed recipient,
        address token,
        uint256 amount,
        uint64 first,
        uint32 every,
        uint32 parts
    );
    event Added(uint256 indexed id, address indexed from, uint256 amount);
    event Lengthened(uint256 indexed id, uint64 next, uint32 partsLeft);
    event Released(uint256 indexed id, address indexed recipient, uint256 amount, uint32 partsLeft);

    error Busy();
    error NoSuchLock();
    error Finished();
    error NotDue(uint64 next);
    error PartDue();
    error NotLocker();
    error BadRecipient();
    error BadSchedule();
    error BadAmount();
    error BadToken();
    error TransferFailed();
    error NoChange();

    modifier guarded() {
        if (_guard != 1) revert Busy();
        _guard = 2;
        _;
        _guard = 1;
    }

    /*//////////////////////////////////////////////////////////////
                                 WRITE
    //////////////////////////////////////////////////////////////*/

    /// @notice Lock money. For the chain's own coin pass token = address(0) and send `amount` as value.
    ///         For a token, approve exactly `amount` first. The lock records what actually arrived.
    /// @param recipient Where the money goes when due. Fixed forever.
    /// @param first     When the first (or only) part is due. Must be in the future.
    /// @param every     Seconds between parts; 0 for a one-date lock.
    /// @param parts     Number of parts; 1 for a one-date lock.
    function lock(address token, uint256 amount, address recipient, uint64 first, uint32 every, uint32 parts)
        external
        payable
        guarded
        returns (uint256 id)
    {
        if (recipient == address(0) || recipient == address(this)) revert BadRecipient();
        _checkSchedule(block.timestamp, first, every, parts);
        uint256 received = _take(token, amount);
        if (received == 0 || received < parts || received > type(uint128).max) revert BadAmount();

        id = ++count;
        _locks[id] = Lock({
            token: token,
            next: first,
            every: every,
            recipient: recipient,
            partsLeft: parts,
            locker: msg.sender,
            created: uint64(block.timestamp),
            left: uint128(received),
            paid: 0
        });
        _byLocker[msg.sender].push(id);
        _byRecipient[recipient].push(id);
        emit Locked(id, msg.sender, recipient, token, received, first, every, parts);
    }

    /// @notice Add money to a lock. Anyone may add; the money follows the lock's schedule and goes to
    ///         its recipient. Not allowed while a part is due: release it first.
    function addMoney(uint256 id, uint256 amount) external payable guarded {
        Lock storage l = _open(id);
        if (block.timestamp >= l.next) revert PartDue();
        uint256 received = _take(l.token, amount);
        uint256 newLeft = uint256(l.left) + received;
        if (received == 0 || newLeft + l.paid > type(uint128).max) revert BadAmount();
        l.left = uint128(newLeft);
        emit Added(id, msg.sender, received);
    }

    /// @notice Make a lock last longer: move the next part later, add parts, or both. Only the person
    ///         who made the lock may do this, only while no part is due, and never past the ceiling.
    ///         Nothing can make a lock shorter.
    function lengthen(uint256 id, uint64 newNext, uint32 addParts) external guarded {
        Lock storage l = _open(id);
        if (msg.sender != l.locker) revert NotLocker();
        if (block.timestamp >= l.next) revert PartDue();
        if (newNext < l.next) revert BadSchedule();
        if (newNext == l.next && addParts == 0) revert NoChange();
        if (addParts != 0 && l.every == 0) revert BadSchedule();
        uint256 newParts = uint256(l.partsLeft) + addParts;
        if (newParts > MAX_PARTS || l.left < newParts) revert BadSchedule();
        _checkSchedule(l.created, newNext, l.every, uint32(newParts));
        l.next = newNext;
        l.partsLeft = uint32(newParts);
        emit Lengthened(id, newNext, uint32(newParts));
    }

    /// @notice Pay out every part that is due. Anyone may call it; the money only ever goes to the
    ///         lock's recipient. If the recipient or the token refuses the payment (a contract that
    ///         rejects the coin, an address the token's issuer froze, a paused token), the call reverts
    ///         and the lock stays exactly as it was, due and payable, until the payment can go through.
    ///         One lock's refusal never affects another lock.
    function release(uint256 id) external guarded returns (uint256 amount) {
        Lock storage l = _open(id);
        uint64 next = l.next;
        if (block.timestamp < next) revert NotDue(next);
        uint256 partsLeft = l.partsLeft;
        uint256 due = l.every == 0 ? partsLeft : 1 + (block.timestamp - next) / l.every;
        if (due > partsLeft) due = partsLeft;
        uint256 left = l.left;
        amount = due == partsLeft ? left : (left * due) / partsLeft;

        l.left = uint128(left - amount);
        l.paid += uint128(amount);
        l.partsLeft = uint32(partsLeft - due);
        if (due < partsLeft) l.next = uint64(next + due * l.every);
        address recipient = l.recipient;
        address token = l.token;
        emit Released(id, recipient, amount, uint32(partsLeft - due));

        if (amount != 0 && !_send(token, recipient, amount)) revert TransferFailed();
    }

    /*//////////////////////////////////////////////////////////////
                                  READ
    //////////////////////////////////////////////////////////////*/

    function getLock(uint256 id) external view returns (Lock memory) {
        return _locks[id];
    }

    /// @notice When the last part is due, or 0 if the lock is finished or does not exist.
    function endsAt(uint256 id) public view returns (uint256) {
        Lock storage l = _locks[id];
        if (l.partsLeft == 0) return 0;
        return uint256(l.next) + uint256(l.partsLeft - 1) * l.every;
    }

    /// @notice What `release(id)` would pay right now, and how many parts that is.
    function releasable(uint256 id) external view returns (uint256 amount, uint256 parts) {
        Lock storage l = _locks[id];
        if (l.partsLeft == 0 || block.timestamp < l.next) return (0, 0);
        parts = l.every == 0 ? l.partsLeft : 1 + (block.timestamp - l.next) / l.every;
        if (parts > l.partsLeft) parts = l.partsLeft;
        amount = parts == l.partsLeft ? l.left : (uint256(l.left) * parts) / l.partsLeft;
    }

    function lockCountBy(address locker) external view returns (uint256) {
        return _byLocker[locker].length;
    }

    function lockCountFor(address recipient) external view returns (uint256) {
        return _byRecipient[recipient].length;
    }

    /// @notice Ids of locks made by `locker`, a page at a time, oldest first.
    function locksBy(address locker, uint256 start, uint256 max) external view returns (uint256[] memory) {
        return _page(_byLocker[locker], start, max);
    }

    /// @notice Ids of locks that pay `recipient`, a page at a time, oldest first. Anyone can make a lock
    ///         that pays anyone, so this list can hold locks the recipient never asked for.
    function locksFor(address recipient, uint256 start, uint256 max) external view returns (uint256[] memory) {
        return _page(_byRecipient[recipient], start, max);
    }

    /*//////////////////////////////////////////////////////////////
                                INTERNAL
    //////////////////////////////////////////////////////////////*/

    function _open(uint256 id) private view returns (Lock storage l) {
        l = _locks[id];
        if (l.locker == address(0)) revert NoSuchLock();
        if (l.partsLeft == 0) revert Finished();
    }

    /// @dev Every part lies in the future of `block.timestamp` and no later than `created + MAX_LOCK`.
    ///      All arithmetic is in uint256, so nothing can wrap.
    function _checkSchedule(uint256 created, uint64 first, uint32 every, uint32 parts) private view {
        if (parts == 0 || parts > MAX_PARTS) revert BadSchedule();
        if (every == 0 ? parts != 1 : every < MIN_EVERY) revert BadSchedule();
        if (first <= block.timestamp) revert BadSchedule();
        uint256 end = uint256(first) + uint256(parts - 1) * every;
        if (end > created + MAX_LOCK) revert BadSchedule();
    }

    /// @dev Pull money in and return what actually arrived.
    function _take(address token, uint256 amount) private returns (uint256) {
        if (token == address(0)) {
            if (msg.value != amount) revert BadAmount();
            return amount;
        }
        if (msg.value != 0) revert BadAmount();
        if (token.code.length == 0) revert BadToken();
        uint256 before = _balanceOf(token);
        (bool ok, bytes memory ret) =
            token.call(abi.encodeWithSelector(0x23b872dd, msg.sender, address(this), amount)); // transferFrom
        if (!ok || (ret.length != 0 && (ret.length < 32 || abi.decode(ret, (uint256)) != 1))) {
            revert TransferFailed();
        }
        uint256 afterwards = _balanceOf(token);
        if (afterwards < before) revert BadToken();
        return afterwards - before;
    }

    function _balanceOf(address token) private view returns (uint256) {
        (bool ok, bytes memory ret) = token.staticcall(abi.encodeWithSelector(0x70a08231, address(this))); // balanceOf
        if (!ok || ret.length < 32) revert BadToken();
        return abi.decode(ret, (uint256));
    }

    /// @dev Send money out and report whether it arrived. Return data is never copied, so a hostile
    ///      recipient or token cannot make the caller pay to copy a huge answer.
    function _send(address token, address to, uint256 amount) private returns (bool ok) {
        if (token == address(0)) {
            assembly ("memory-safe") {
                ok := call(gas(), to, amount, 0, 0, 0, 0)
            }
            return ok;
        }
        if (token.code.length == 0) return false;
        bytes memory data = abi.encodeWithSelector(0xa9059cbb, to, amount); // transfer
        uint256 size;
        uint256 word;
        assembly ("memory-safe") {
            mstore(0, 0)
            ok := call(gas(), token, 0, add(data, 32), mload(data), 0, 32)
            size := returndatasize()
            word := mload(0)
        }
        // No return value (old tokens) counts as success; otherwise it must be exactly true.
        return ok && (size == 0 || (size >= 32 && word == 1));
    }

    function _page(uint256[] storage all, uint256 start, uint256 max) private view returns (uint256[] memory out) {
        uint256 n = all.length;
        if (start >= n) return new uint256[](0);
        uint256 end = n - start > max ? start + max : n;
        out = new uint256[](end - start);
        for (uint256 i = start; i < end; ++i) {
            out[i - start] = all[i];
        }
    }
}
