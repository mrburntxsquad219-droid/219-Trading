import { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  Firestore,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { Auth } from 'firebase/auth';
import { auth, db, friendAuth, friendDb, handleFirestoreError, OperationType } from '../firebase';
import { BLUEPRINT_LIMITS, generateSafeId, isValidId, sanitizeText } from '../lib/validation';
import { waitForPendingRegistration } from './authService';
import {
  DemoCurrency,
  DemoTradeSide,
  PaymentRailMethod,
  PotWithdrawMode,
  RoomActivity,
  RoomMember,
  RoomTrade,
  TradeCloseReason,
  TradingRoom,
  UserDirectory,
  UserRole,
} from '../types';

const BOOTSTRAPPED_ADMIN_EMAIL = 'mr.burntxsquad219@gmail.com';

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'RM_';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export async function syncUserProfileOnDb(
  firebaseUser: FirebaseUser,
  targetDb: Firestore = db
): Promise<UserDirectory> {
  const matchingAuth: Auth = targetDb === friendDb ? friendAuth : auth;
  await waitForPendingRegistration(matchingAuth);

  const uid = firebaseUser.uid;
  if (!isValidId(uid)) {
    throw new Error('Invalid user ID.');
  }

  const userRef = doc(targetDb, 'users', uid);
  const dirRef = doc(targetDb, 'directory', uid);

  const [uSnap, dSnap] = await Promise.all([getDoc(userRef), getDoc(dirRef)]);
  if (uSnap.exists() && dSnap.exists()) {
    return dSnap.data() as UserDirectory;
  }

  const email = sanitizeText(
    firebaseUser.email || `${uid}@oauth.fieldline.local`,
    BLUEPRINT_LIMITS.EMAIL_MAX
  );
  const fallbackName = email.split('@')[0] || 'Trader';
  const displayName = sanitizeText(
    firebaseUser.displayName || fallbackName,
    BLUEPRINT_LIMITS.DISPLAY_NAME_MAX
  );
  const avatarUrl = firebaseUser.photoURL
    ? sanitizeText(firebaseUser.photoURL, BLUEPRINT_LIMITS.AVATAR_URL_MAX)
    : undefined;
  const initialRole: UserRole =
    firebaseUser.email === BOOTSTRAPPED_ADMIN_EMAIL && firebaseUser.emailVerified
      ? 'admin'
      : 'member';

  if (!uSnap.exists()) {
    await setDoc(userRef, {
      uid,
      email,
      displayName,
      ...(avatarUrl ? { avatarUrl } : {}),
      role: initialRole,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  if (!dSnap.exists()) {
    await setDoc(dirRef, {
      uid,
      displayName,
      ...(avatarUrl ? { avatarUrl } : {}),
      role: initialRole,
      updatedAt: serverTimestamp(),
    });
  }

  const refreshed = await getDoc(dirRef);
  return refreshed.data() as UserDirectory;
}

export async function createTradingRoom(
  user: UserDirectory,
  roomName = 'Boom 50 Co-Trade Room',
  targetDb: Firestore = db
): Promise<string> {
  if (!isValidId(user.uid)) throw new Error('Invalid user ID.');
  const roomId = generateRoomCode();
  const safeName = sanitizeText(roomName, 80) || 'Boom 50 Co-Trade Room';
  const safeDisplayName = sanitizeText(user.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) || 'Trader';

  const batch = writeBatch(targetDb);
  batch.set(doc(targetDb, 'tradingRooms', roomId), {
    roomId,
    name: safeName,
    createdBy: user.uid,
    currency: 'MXN' as DemoCurrency,
    potBalance: 0,
    memberIds: [user.uid],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(targetDb, 'tradingRooms', roomId, 'members', user.uid), {
    roomId,
    userId: user.uid,
    displayName: safeDisplayName,
    ...(user.avatarUrl
      ? { avatarUrl: sanitizeText(user.avatarUrl, BLUEPRINT_LIMITS.AVATAR_URL_MAX) }
      : {}),
    currency: 'MXN' as DemoCurrency,
    balance: 10000,
    realizedProfit: 0,
    totalContributedToPot: 0,
    activeSymbol: 'BOOM_50',
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(targetDb, 'users', user.uid, 'roomRefs', roomId), {
    roomId,
    userId: user.uid,
    joinedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return roomId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tradingRooms/${roomId}`);
  }
}

export async function joinTradingRoom(
  rawRoomId: string,
  user: UserDirectory,
  targetDb: Firestore = db
): Promise<string> {
  const roomId = rawRoomId.trim();
  if (!isValidId(roomId) || !isValidId(user.uid)) {
    throw new Error('Invalid room code.');
  }

  const roomRef = doc(targetDb, 'tradingRooms', roomId);
  const memberRef = doc(targetDb, 'tradingRooms', roomId, 'members', user.uid);
  const refDoc = doc(targetDb, 'users', user.uid, 'roomRefs', roomId);
  const safeDisplayName = sanitizeText(user.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) || 'Friend';

  try {
    await runTransaction(targetDb, async (tx) => {
      const [roomSnap, memberSnap, refSnap] = await Promise.all([
        tx.get(roomRef),
        tx.get(memberRef),
        tx.get(refDoc),
      ]);
      if (!roomSnap.exists()) {
        throw new Error('Room not found. Check the invite code and try again.');
      }
      const roomData = roomSnap.data() as TradingRoom;
      const alreadyMember = roomData.memberIds.includes(user.uid);
      if (!alreadyMember && roomData.memberIds.length >= 4) {
        throw new Error('This trading room is full.');
      }

      if (alreadyMember && memberSnap.exists() && refSnap.exists()) {
        return;
      }

      if (!alreadyMember) {
        tx.update(roomRef, {
          memberIds: [...roomData.memberIds, user.uid],
          updatedAt: serverTimestamp(),
        });
      }

      if (!memberSnap.exists()) {
        tx.set(memberRef, {
          roomId,
          userId: user.uid,
          displayName: safeDisplayName,
          ...(user.avatarUrl
            ? { avatarUrl: sanitizeText(user.avatarUrl, BLUEPRINT_LIMITS.AVATAR_URL_MAX) }
            : {}),
          currency: roomData.currency || 'MXN',
          balance: 10000,
          realizedProfit: 0,
          totalContributedToPot: 0,
          activeSymbol: 'BOOM_50',
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (!refSnap.exists()) {
        tx.set(refDoc, {
          roomId,
          userId: user.uid,
          joinedAt: serverTimestamp(),
        });
      }
    });
    return roomId;
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Room not found') || error.message.includes('full'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tradingRooms/${roomId}`);
  }
}

export async function ensureDefaultTradingRoom(
  user: UserDirectory,
  preferredRoomId?: string | null,
  targetDb: Firestore = db
): Promise<string> {
  if (!isValidId(user.uid)) throw new Error('Invalid user ID.');

  if (preferredRoomId && isValidId(preferredRoomId)) {
    try {
      return await joinTradingRoom(preferredRoomId, user, targetDb);
    } catch {
      // fall through to user's saved room or create a new room
    }
  }

  try {
    const refsSnap = await getDocs(query(collection(targetDb, 'users', user.uid, 'roomRefs'), limit(10)));
    const sortedRefs = refsSnap.docs.sort((a, b) => {
      const aMs = (a.data().joinedAt?.toMillis?.() as number | undefined) ?? 0;
      const bMs = (b.data().joinedAt?.toMillis?.() as number | undefined) ?? 0;
      return bMs - aMs;
    });

    for (const refDoc of sortedRefs) {
      const rId = refDoc.id;
      try {
        const roomSnap = await getDoc(doc(targetDb, 'tradingRooms', rId));
        if (roomSnap.exists()) {
          const rData = roomSnap.data() as TradingRoom;
          if (rData.memberIds.includes(user.uid)) {
            return rId;
          }
        }
      } catch {
        // ignore stale ref
      }
    }
  } catch {
    // create fresh room if refs fetch failed
  }

  return createTradingRoom(user, 'Boom 50 Co-Trade Room', targetDb);
}

export async function updateMemberActiveSymbol(
  roomId: string,
  uid: string,
  symbol: string,
  targetDb: Firestore = db
): Promise<void> {
  if (!isValidId(roomId) || !isValidId(uid)) return;
  const cleanSymbol = symbol.toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 24);
  if (!cleanSymbol) return;
  try {
    await updateDoc(doc(targetDb, 'tradingRooms', roomId, 'members', uid), {
      activeSymbol: cleanSymbol,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-critical sync
  }
}

export async function resetRoomMemberDemoBalance(
  roomId: string,
  uid: string,
  targetDb: Firestore = db
): Promise<void> {
  if (!isValidId(roomId) || !isValidId(uid)) throw new Error('Invalid identifiers.');
  try {
    await updateDoc(doc(targetDb, 'tradingRooms', roomId, 'members', uid), {
      balance: 10000,
      realizedProfit: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tradingRooms/${roomId}/members/${uid}`);
  }
}

export async function openRoomTrade(
  params: {
    roomId: string;
    uid: string;
    userName: string;
    symbol: string;
    symbolName: string;
    side: DemoTradeSide;
    stake: number;
    currency: DemoCurrency;
    entryPrice: number;
    stopLoss?: number;
    takeProfit?: number;
  },
  targetDb: Firestore = db
): Promise<string> {
  if (!isValidId(params.roomId) || !isValidId(params.uid)) {
    throw new Error('Invalid room or user ID.');
  }
  const tradeId = generateSafeId('rtrd');
  const cleanSymbol = params.symbol.toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 24);
  const cleanName = sanitizeText(params.symbolName, 60);
  const cleanUserName = sanitizeText(params.userName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) || 'Trader';
  const stake = Number(params.stake.toFixed(2));
  const entryPrice = Number(params.entryPrice.toFixed(4));

  if (!cleanSymbol || !cleanName) throw new Error('Invalid symbol.');
  if (!(stake > 0 && stake <= 1000000)) throw new Error('Stake must be greater than 0.');
  if (!(entryPrice > 0)) throw new Error('Entry price must be positive.');

  try {
    await setDoc(doc(targetDb, 'tradingRooms', params.roomId, 'trades', tradeId), {
      roomId: params.roomId,
      userId: params.uid,
      userName: cleanUserName,
      symbol: cleanSymbol,
      symbolName: cleanName,
      side: params.side,
      stake,
      currency: params.currency,
      entryPrice,
      ...(params.stopLoss && params.stopLoss > 0
        ? { stopLoss: Number(params.stopLoss.toFixed(4)) }
        : {}),
      ...(params.takeProfit && params.takeProfit > 0
        ? { takeProfit: Number(params.takeProfit.toFixed(4)) }
        : {}),
      status: 'open',
      openedAt: serverTimestamp(),
    });
    return tradeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tradingRooms/${params.roomId}/trades/${tradeId}`);
  }
}

export async function updateRoomTradeLimits(
  params: {
    roomId: string;
    tradeId: string;
    stopLoss?: number;
    takeProfit?: number;
  },
  targetDb: Firestore = db
): Promise<void> {
  if (!isValidId(params.roomId) || !isValidId(params.tradeId)) {
    throw new Error('Invalid trade identifier.');
  }
  const tradeRef = doc(targetDb, 'tradingRooms', params.roomId, 'trades', params.tradeId);
  const stopLoss =
    typeof params.stopLoss === 'number' && Number.isFinite(params.stopLoss) && params.stopLoss > 0
      ? Number(params.stopLoss.toFixed(4))
      : undefined;
  const takeProfit =
    typeof params.takeProfit === 'number' && Number.isFinite(params.takeProfit) && params.takeProfit > 0
      ? Number(params.takeProfit.toFixed(4))
      : undefined;

  try {
    await updateDoc(tradeRef, {
      stopLoss: stopLoss ?? deleteField(),
      takeProfit: takeProfit ?? deleteField(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `tradingRooms/${params.roomId}/trades/${params.tradeId}`
    );
  }
}

export async function closeRoomTrade(
  params: {
    roomId: string;
    tradeId: string;
    uid: string;
    closePrice: number;
    pnl: number;
    closeReason?: TradeCloseReason;
  },
  targetDb: Firestore = db
): Promise<void> {
  if (!isValidId(params.roomId) || !isValidId(params.tradeId) || !isValidId(params.uid)) {
    throw new Error('Invalid trade identifier.');
  }
  const closePrice = Number(params.closePrice.toFixed(4));
  const pnl = Number(params.pnl.toFixed(2));
  const tradeRef = doc(targetDb, 'tradingRooms', params.roomId, 'trades', params.tradeId);
  const memberRef = doc(targetDb, 'tradingRooms', params.roomId, 'members', params.uid);

  try {
    await runTransaction(targetDb, async (tx) => {
      const [tradeSnap, memberSnap] = await Promise.all([tx.get(tradeRef), tx.get(memberRef)]);
      if (!tradeSnap.exists() || !memberSnap.exists()) {
        throw new Error('Trade or member account not found.');
      }
      const trade = tradeSnap.data() as RoomTrade;
      if (trade.status === 'closed') return;

      const member = memberSnap.data() as RoomMember;
      const nextBalance = Math.max(0, Math.min(100000000, Number((member.balance + pnl).toFixed(2))));
      const profitGain = pnl > 0 ? pnl : 0;
      const nextProfit = Math.min(100000000, Number((member.realizedProfit + profitGain).toFixed(2)));

      tx.update(tradeRef, {
        status: 'closed',
        closePrice,
        pnl,
        ...(params.closeReason ? { closeReason: params.closeReason } : {}),
        closedAt: serverTimestamp(),
      });
      tx.update(memberRef, {
        balance: nextBalance,
        realizedProfit: nextProfit,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `tradingRooms/${params.roomId}/trades/${params.tradeId}`
    );
  }
}

export async function deleteRoomTrade(
  roomId: string,
  tradeId: string,
  targetDb: Firestore = db
): Promise<void> {
  if (!isValidId(roomId) || !isValidId(tradeId)) throw new Error('Invalid trade ID.');
  try {
    await deleteDoc(doc(targetDb, 'tradingRooms', roomId, 'trades', tradeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tradingRooms/${roomId}/trades/${tradeId}`);
  }
}

export async function sendFundsToFriend(
  params: {
    roomId: string;
    fromUid: string;
    fromName: string;
    toUid: string;
    toName: string;
    amount: number;
    currency: DemoCurrency;
    note?: string;
  },
  targetDb: Firestore = db
): Promise<void> {
  if (!isValidId(params.roomId) || !isValidId(params.fromUid) || !isValidId(params.toUid)) {
    throw new Error('Invalid transfer participants.');
  }
  if (params.fromUid === params.toUid) {
    throw new Error('Choose a friend to send funds to.');
  }
  const amount = Number(params.amount.toFixed(2));
  if (!(amount > 0 && amount <= 1000000)) {
    throw new Error('Transfer amount must be greater than 0.');
  }

  const fromRef = doc(targetDb, 'tradingRooms', params.roomId, 'members', params.fromUid);
  const toRef = doc(targetDb, 'tradingRooms', params.roomId, 'members', params.toUid);
  const eventId = generateSafeId('act');
  const eventRef = doc(targetDb, 'tradingRooms', params.roomId, 'activity', eventId);
  const cleanNote = params.note ? sanitizeText(params.note, 160) : '';

  try {
    await runTransaction(targetDb, async (tx) => {
      const [fromSnap, toSnap] = await Promise.all([tx.get(fromRef), tx.get(toRef)]);
      if (!fromSnap.exists() || !toSnap.exists()) {
        throw new Error('Both traders must be in the room.');
      }
      const fromData = fromSnap.data() as RoomMember;
      const toData = toSnap.data() as RoomMember;
      if (fromData.balance < amount) {
        throw new Error('Insufficient balance to send funds.');
      }

      const nextFromBalance = Number((fromData.balance - amount).toFixed(2));
      const nextToBalance = Math.min(100000000, Number((toData.balance + amount).toFixed(2)));

      tx.update(fromRef, {
        balance: nextFromBalance,
        updatedAt: serverTimestamp(),
      });
      tx.update(toRef, {
        balance: nextToBalance,
        updatedAt: serverTimestamp(),
      });
      tx.set(eventRef, {
        roomId: params.roomId,
        type: 'transfer',
        fromUserId: params.fromUid,
        fromUserName: sanitizeText(params.fromName, 80) || fromData.displayName,
        toUserId: params.toUid,
        toUserName: sanitizeText(params.toName, 80) || toData.displayName,
        amount,
        currency: params.currency,
        source: 'balance',
        ...(cleanNote ? { note: cleanNote } : {}),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Insufficient') || error.message.includes('Both traders'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tradingRooms/${params.roomId}/activity/${eventId}`);
  }
}

export async function contributeToSharedPot(
  params: {
    roomId: string;
    uid: string;
    userName: string;
    amount: number;
    useProfitsFirst?: boolean;
    currency: DemoCurrency;
    note?: string;
  },
  targetDb: Firestore = db
): Promise<void> {
  if (!isValidId(params.roomId) || !isValidId(params.uid)) {
    throw new Error('Invalid room or user ID.');
  }
  const amount = Number(params.amount.toFixed(2));
  if (!(amount > 0 && amount <= 1000000)) {
    throw new Error('Contribution amount must be greater than 0.');
  }

  const roomRef = doc(targetDb, 'tradingRooms', params.roomId);
  const memberRef = doc(targetDb, 'tradingRooms', params.roomId, 'members', params.uid);
  const eventId = generateSafeId('act');
  const eventRef = doc(targetDb, 'tradingRooms', params.roomId, 'activity', eventId);
  const cleanNote = params.note ? sanitizeText(params.note, 160) : '';

  try {
    await runTransaction(targetDb, async (tx) => {
      const [roomSnap, memberSnap] = await Promise.all([tx.get(roomRef), tx.get(memberRef)]);
      if (!roomSnap.exists() || !memberSnap.exists()) {
        throw new Error('Room or member account not found.');
      }
      const room = roomSnap.data() as TradingRoom;
      const member = memberSnap.data() as RoomMember;

      if (params.useProfitsFirst && member.realizedProfit < amount) {
        throw new Error(
          `Available realized profits (${member.realizedProfit.toFixed(2)} ${params.currency}) are less than ${amount.toFixed(2)}.`
        );
      }
      if (member.balance < amount) {
        throw new Error('Insufficient balance for pot contribution.');
      }

      const profitUsed = Math.min(member.realizedProfit, amount);
      const nextBalance = Number((member.balance - amount).toFixed(2));
      const nextProfit = Number((member.realizedProfit - profitUsed).toFixed(2));
      const nextTotalPotContrib = Math.min(
        100000000,
        Number((member.totalContributedToPot + amount).toFixed(2))
      );
      const nextRoomPot = Math.min(100000000, Number((room.potBalance + amount).toFixed(2)));

      tx.update(memberRef, {
        balance: nextBalance,
        realizedProfit: nextProfit,
        totalContributedToPot: nextTotalPotContrib,
        updatedAt: serverTimestamp(),
      });
      tx.update(roomRef, {
        potBalance: nextRoomPot,
        updatedAt: serverTimestamp(),
      });
      tx.set(eventRef, {
        roomId: params.roomId,
        type: 'pot_deposit',
        fromUserId: params.uid,
        fromUserName: sanitizeText(params.userName, 80) || member.displayName,
        amount,
        currency: params.currency,
        source: profitUsed > 0 ? 'profit' : 'balance',
        ...(cleanNote ? { note: cleanNote } : {}),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Available realized profits') ||
        error.message.includes('Insufficient balance'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tradingRooms/${params.roomId}/activity/${eventId}`);
  }
}

export async function requestSharedPotWithdrawal(
  params: {
    roomId: string;
    uid: string;
    userName: string;
    amount: number;
    mode: PotWithdrawMode;
    currency: DemoCurrency;
  },
  targetDb: Firestore = db
): Promise<void> {
  if (!isValidId(params.roomId) || !isValidId(params.uid)) {
    throw new Error('Invalid room or user ID.');
  }
  const amount = Number(params.amount.toFixed(2));
  if (!(amount > 0 && amount <= 1000000)) {
    throw new Error('Withdrawal amount must be greater than 0.');
  }

  const roomRef = doc(targetDb, 'tradingRooms', params.roomId);
  const eventId = generateSafeId('act');
  const eventRef = doc(targetDb, 'tradingRooms', params.roomId, 'activity', eventId);
  const cleanName = sanitizeText(params.userName, 80) || 'Trader';

  try {
    await runTransaction(targetDb, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) throw new Error('Room not found.');
      const room = roomSnap.data() as TradingRoom;

      if (!room.memberIds.includes(params.uid)) {
        throw new Error('You must be a member of this trading room.');
      }
      if (room.memberIds.length < 2) {
        throw new Error('Wait for your partner to join—both traders must agree before withdrawing from the Shared Pot.');
      }
      if (room.potWithdrawRequestedBy) {
        throw new Error('A withdrawal proposal is already pending partner agreement.');
      }
      if (room.potBalance <= 0) {
        throw new Error('The shared pot is currently empty.');
      }
      if (amount > room.potBalance) {
        throw new Error(`Requested withdrawal (${amount.toFixed(2)}) exceeds Shared Pot balance (${room.potBalance.toFixed(2)}).`);
      }
      if (params.mode === 'split_even' && amount < room.memberIds.length * 0.01) {
        throw new Error('Withdrawal amount is too small to split evenly.');
      }

      tx.update(roomRef, {
        potWithdrawRequestedBy: params.uid,
        potWithdrawRequestedByName: cleanName,
        potWithdrawAmount: amount,
        potWithdrawMode: params.mode,
        potWithdrawApprovals: [params.uid],
        potWithdrawRequestedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(eventRef, {
        roomId: params.roomId,
        type: 'pot_withdraw_request',
        fromUserId: params.uid,
        fromUserName: cleanName,
        amount,
        currency: params.currency,
        source: 'pot',
        note:
          params.mode === 'split_even'
            ? 'Proposed splitting Shared Pot evenly (awaiting partner agreement)'
            : `Proposed withdrawing to ${cleanName} (awaiting partner agreement)`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Wait for your partner') ||
        error.message.includes('already pending') ||
        error.message.includes('empty') ||
        error.message.includes('exceeds') ||
        error.message.includes('too small') ||
        error.message.includes('member'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tradingRooms/${params.roomId}/activity/${eventId}`);
  }
}

export async function approveSharedPotWithdrawal(
  params: {
    roomId: string;
    uid: string;
    userName: string;
    currency: DemoCurrency;
  },
  targetDb: Firestore = db
): Promise<{ executed: boolean; amount: number }> {
  if (!isValidId(params.roomId) || !isValidId(params.uid)) {
    throw new Error('Invalid room or user ID.');
  }

  const roomRef = doc(targetDb, 'tradingRooms', params.roomId);
  const eventId = generateSafeId('act');
  const eventRef = doc(targetDb, 'tradingRooms', params.roomId, 'activity', eventId);
  const cleanName = sanitizeText(params.userName, 80) || 'Trader';

  try {
    return await runTransaction(targetDb, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) throw new Error('Room not found.');
      const room = roomSnap.data() as TradingRoom;

      if (!room.memberIds.includes(params.uid)) {
        throw new Error('You must be a member of this trading room.');
      }
      if (!room.potWithdrawRequestedBy || typeof room.potWithdrawAmount !== 'number') {
        throw new Error('There is no active Shared Pot withdrawal proposal.');
      }
      const existingApprovals = Array.isArray(room.potWithdrawApprovals)
        ? room.potWithdrawApprovals
        : [];
      if (existingApprovals.includes(params.uid)) {
        throw new Error('You already agreed. Waiting for your partner to agree.');
      }

      const nextApprovals = [...existingApprovals, params.uid];
      if (nextApprovals.length < room.memberIds.length) {
        tx.update(roomRef, {
          potWithdrawApprovals: nextApprovals,
          updatedAt: serverTimestamp(),
        });
        return { executed: false, amount: room.potWithdrawAmount };
      }

      const memberRefs = room.memberIds.map((mId) =>
        doc(targetDb, 'tradingRooms', params.roomId, 'members', mId)
      );
      const memberSnaps = await Promise.all(memberRefs.map((ref) => tx.get(ref)));
      const activeMembers = memberSnaps.filter((s) => s.exists());
      if (activeMembers.length < 2) {
        throw new Error('Both traders must be active in the room to release Shared Pot funds.');
      }

      const payout = Math.min(room.potBalance, Number(room.potWithdrawAmount.toFixed(2)));
      if (!(payout > 0)) {
        throw new Error('The shared pot balance is insufficient.');
      }

      const mode: PotWithdrawMode = room.potWithdrawMode ?? 'split_even';
      if (mode === 'to_requester') {
        const requesterSnap = activeMembers.find((s) => s.id === room.potWithdrawRequestedBy);
        if (!requesterSnap) {
          throw new Error('Requesting trader is no longer in the room.');
        }
        const mData = requesterSnap.data() as RoomMember;
        tx.update(requesterSnap.ref, {
          balance: Math.min(100000000, Number((mData.balance + payout).toFixed(2))),
          updatedAt: serverTimestamp(),
        });
      } else {
        const count = activeMembers.length;
        const baseShare = Math.floor((payout / count) * 100) / 100;
        const remainder = Number((payout - baseShare * count).toFixed(2));
        activeMembers.forEach((mSnap, index) => {
          const mData = mSnap.data() as RoomMember;
          const extra = index === 0 ? remainder : 0;
          const share = Number((baseShare + extra).toFixed(2));
          if (share > 0) {
            tx.update(mSnap.ref, {
              balance: Math.min(100000000, Number((mData.balance + share).toFixed(2))),
              updatedAt: serverTimestamp(),
            });
          }
        });
      }

      const nextPotBalance = Math.max(0, Number((room.potBalance - payout).toFixed(2)));
      tx.update(roomRef, {
        potBalance: nextPotBalance,
        potWithdrawRequestedBy: deleteField(),
        potWithdrawRequestedByName: deleteField(),
        potWithdrawAmount: deleteField(),
        potWithdrawMode: deleteField(),
        potWithdrawApprovals: deleteField(),
        potWithdrawRequestedAt: deleteField(),
        updatedAt: serverTimestamp(),
      });

      tx.set(eventRef, {
        roomId: params.roomId,
        type: 'pot_withdraw',
        fromUserId: params.uid,
        fromUserName: cleanName,
        amount: payout,
        currency: params.currency,
        source: 'pot',
        note:
          mode === 'to_requester'
            ? `Unanimous agreement: released to ${room.potWithdrawRequestedByName || 'requester'}`
            : `Unanimous agreement: split evenly across ${activeMembers.length} traders`,
        createdAt: serverTimestamp(),
      });

      return { executed: true, amount: payout };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('already agreed') ||
        error.message.includes('no active') ||
        error.message.includes('Both traders') ||
        error.message.includes('insufficient') ||
        error.message.includes('member'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tradingRooms/${params.roomId}/activity/${eventId}`);
  }
}

export async function cancelSharedPotWithdrawal(
  params: {
    roomId: string;
    uid: string;
    userName: string;
    currency: DemoCurrency;
  },
  targetDb: Firestore = db
): Promise<void> {
  if (!isValidId(params.roomId) || !isValidId(params.uid)) {
    throw new Error('Invalid room or user ID.');
  }

  const roomRef = doc(targetDb, 'tradingRooms', params.roomId);
  const eventId = generateSafeId('act');
  const eventRef = doc(targetDb, 'tradingRooms', params.roomId, 'activity', eventId);
  const cleanName = sanitizeText(params.userName, 80) || 'Trader';

  try {
    await runTransaction(targetDb, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) throw new Error('Room not found.');
      const room = roomSnap.data() as TradingRoom;
      if (!room.memberIds.includes(params.uid)) {
        throw new Error('You must be a member of this trading room.');
      }
      if (!room.potWithdrawRequestedBy) return;

      const isRequester = room.potWithdrawRequestedBy === params.uid;
      const loggedAmount = Math.max(
        0.01,
        Math.min(1000000, Number((room.potWithdrawAmount ?? 0.01).toFixed(2)))
      );

      tx.update(roomRef, {
        potWithdrawRequestedBy: deleteField(),
        potWithdrawRequestedByName: deleteField(),
        potWithdrawAmount: deleteField(),
        potWithdrawMode: deleteField(),
        potWithdrawApprovals: deleteField(),
        potWithdrawRequestedAt: deleteField(),
        updatedAt: serverTimestamp(),
      });

      tx.set(eventRef, {
        roomId: params.roomId,
        type: 'pot_withdraw_cancel',
        fromUserId: params.uid,
        fromUserName: cleanName,
        amount: loggedAmount,
        currency: params.currency,
        source: 'pot',
        note: isRequester
          ? 'Cancelled Shared Pot withdrawal request'
          : 'Declined Shared Pot withdrawal request',
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tradingRooms/${params.roomId}/activity/${eventId}`);
  }
}

export async function updateTradingRoomPotLimits(
  params: {
    roomId: string;
    potStopLoss?: number;
    potTakeProfit?: number;
    potLimitsEnabled: boolean;
    potAutoDepositPercent?: number;
  },
  targetDb: Firestore = db
): Promise<void> {
  if (!isValidId(params.roomId)) throw new Error('Invalid room ID.');
  const sl =
    typeof params.potStopLoss === 'number' && Number.isFinite(params.potStopLoss) && params.potStopLoss > 0
      ? Math.min(100000000, Number(params.potStopLoss.toFixed(2)))
      : undefined;
  const tp =
    typeof params.potTakeProfit === 'number' && Number.isFinite(params.potTakeProfit) && params.potTakeProfit > 0
      ? Math.min(100000000, Number(params.potTakeProfit.toFixed(2)))
      : undefined;
  const autoDepositPercent =
    typeof params.potAutoDepositPercent === 'number' && Number.isFinite(params.potAutoDepositPercent)
      ? Math.max(0, Math.min(100, Math.round(params.potAutoDepositPercent)))
      : 50;
  const armed = Boolean(params.potLimitsEnabled && (sl !== undefined || tp !== undefined));

  try {
    await updateDoc(doc(targetDb, 'tradingRooms', params.roomId), {
      potStopLoss: sl ?? deleteField(),
      potTakeProfit: tp ?? deleteField(),
      potLimitsEnabled: armed,
      potAutoDepositPercent: autoDepositPercent,
      potAutoTriggeredReason: deleteField(),
      potAutoTriggeredAt: deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tradingRooms/${params.roomId}`);
  }
}

export async function triggerSharedPotLimit(
  params: {
    roomId: string;
    uid: string;
    userName: string;
    reason: 'stop_loss' | 'take_profit';
    triggerPnl: number;
    currency: DemoCurrency;
  },
  targetDb: Firestore = db
): Promise<{ triggered: boolean; triggeredAtMs: number }> {
  if (!isValidId(params.roomId) || !isValidId(params.uid)) {
    return { triggered: false, triggeredAtMs: 0 };
  }
  const roomRef = doc(targetDb, 'tradingRooms', params.roomId);
  const eventId = generateSafeId('act');
  const eventRef = doc(targetDb, 'tradingRooms', params.roomId, 'activity', eventId);

  try {
    const didTrigger = await runTransaction(targetDb, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) return false;
      const room = roomSnap.data() as TradingRoom;
      if (!room.potLimitsEnabled) return false;

      tx.update(roomRef, {
        potLimitsEnabled: false,
        potAutoTriggeredReason: params.reason,
        potAutoTriggeredAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const signedPnl = `${params.triggerPnl >= 0 ? '+' : ''}${params.triggerPnl.toFixed(2)} ${params.currency}`;
      tx.set(eventRef, {
        roomId: params.roomId,
        type: 'pot_limit',
        fromUserId: params.uid,
        fromUserName: sanitizeText(params.userName, 80) || 'Trader',
        amount: Math.max(0.01, Math.min(1000000, Number(Math.abs(params.triggerPnl).toFixed(2)))),
        currency: params.currency,
        source: params.reason === 'stop_loss' ? 'auto_sl' : 'auto_tp',
        note:
          params.reason === 'stop_loss'
            ? `Auto Pot Stop-Loss triggered at ${signedPnl}`
            : `Auto Pot Take-Profit triggered at ${signedPnl}`,
        createdAt: serverTimestamp(),
      });
      return true;
    });

    return {
      triggered: didTrigger,
      triggeredAtMs: didTrigger ? Date.now() : 0,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tradingRooms/${params.roomId}/activity/${eventId}`);
  }
}

export function formatPaymentMethodLabel(method: PaymentRailMethod): string {
  switch (method) {
    case 'debit_card':
      return 'Debit Card';
    case 'credit_card':
      return 'Credit Card';
    case 'bitcoin':
      return 'Bitcoin (BTC)';
    case 'spei':
      return 'SPEI Transfer';
  }
}

export async function depositMemberFunds(
  params: {
    roomId: string;
    uid: string;
    userName: string;
    amount: number;
    method: PaymentRailMethod;
    currency: DemoCurrency;
    reference?: string;
  },
  targetDb: Firestore = db
): Promise<void> {
  if (!isValidId(params.roomId) || !isValidId(params.uid)) {
    throw new Error('Invalid room or user ID.');
  }
  const amount = Number(params.amount.toFixed(2));
  if (!(amount > 0 && amount <= 1000000)) {
    throw new Error('Deposit amount must be between 0.01 and 1,000,000.');
  }

  const memberRef = doc(targetDb, 'tradingRooms', params.roomId, 'members', params.uid);
  const eventId = generateSafeId('act');
  const eventRef = doc(targetDb, 'tradingRooms', params.roomId, 'activity', eventId);
  const cleanName = sanitizeText(params.userName, 80) || 'Trader';
  const cleanRef = params.reference ? sanitizeText(params.reference, 80) : '';
  const methodLabel = formatPaymentMethodLabel(params.method);
  const note = sanitizeText(
    cleanRef ? `Deposit via ${methodLabel} (${cleanRef})` : `Deposit via ${methodLabel}`,
    160
  );

  try {
    await runTransaction(targetDb, async (tx) => {
      const memberSnap = await tx.get(memberRef);
      if (!memberSnap.exists()) {
        throw new Error('Member account not found.');
      }
      const member = memberSnap.data() as RoomMember;
      const nextBalance = Number((member.balance + amount).toFixed(2));
      if (nextBalance > 100000000) {
        throw new Error('Wallet balance cap exceeded.');
      }

      tx.update(memberRef, {
        balance: nextBalance,
        updatedAt: serverTimestamp(),
      });

      tx.set(eventRef, {
        roomId: params.roomId,
        type: 'deposit',
        fromUserId: params.uid,
        fromUserName: cleanName,
        amount,
        currency: params.currency,
        source: params.method,
        note,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Member account') || error.message.includes('cap'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tradingRooms/${params.roomId}/activity/${eventId}`);
  }
}

export async function withdrawMemberFunds(
  params: {
    roomId: string;
    uid: string;
    userName: string;
    amount: number;
    method: PaymentRailMethod;
    currency: DemoCurrency;
    destination?: string;
  },
  targetDb: Firestore = db
): Promise<void> {
  if (!isValidId(params.roomId) || !isValidId(params.uid)) {
    throw new Error('Invalid room or user ID.');
  }
  const amount = Number(params.amount.toFixed(2));
  if (!(amount > 0 && amount <= 1000000)) {
    throw new Error('Withdrawal amount must be between 0.01 and 1,000,000.');
  }

  const memberRef = doc(targetDb, 'tradingRooms', params.roomId, 'members', params.uid);
  const eventId = generateSafeId('act');
  const eventRef = doc(targetDb, 'tradingRooms', params.roomId, 'activity', eventId);
  const cleanName = sanitizeText(params.userName, 80) || 'Trader';
  const cleanDest = params.destination ? sanitizeText(params.destination, 80) : '';
  const methodLabel = formatPaymentMethodLabel(params.method);
  const note = sanitizeText(
    cleanDest ? `Withdrawal via ${methodLabel} (${cleanDest})` : `Withdrawal via ${methodLabel}`,
    160
  );

  try {
    await runTransaction(targetDb, async (tx) => {
      const memberSnap = await tx.get(memberRef);
      if (!memberSnap.exists()) {
        throw new Error('Member account not found.');
      }
      const member = memberSnap.data() as RoomMember;
      if (member.balance < amount) {
        throw new Error('Insufficient wallet balance for withdrawal.');
      }
      const nextBalance = Number((member.balance - amount).toFixed(2));

      tx.update(memberRef, {
        balance: nextBalance,
        updatedAt: serverTimestamp(),
      });

      tx.set(eventRef, {
        roomId: params.roomId,
        type: 'withdraw',
        fromUserId: params.uid,
        fromUserName: cleanName,
        amount,
        currency: params.currency,
        source: params.method,
        note,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Member account') || error.message.includes('Insufficient'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tradingRooms/${params.roomId}/activity/${eventId}`);
  }
}

export type { RoomActivity, RoomMember, RoomTrade, TradingRoom };
