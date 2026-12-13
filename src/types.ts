import { Timestamp } from 'firebase/firestore';

export type UserRole = 'member' | 'lead' | 'admin';
export type ProjectMemberRole = 'owner' | 'editor' | 'viewer';
export type TaskStatus = 'todo' | 'in_progress' | 'in_review' | 'done' | 'archived';

export interface UserPrivate {
  uid: string;
  email: string;
  username?: string;
  displayName: string;
  avatarUrl?: string;
  role: UserRole;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface UserDirectory {
  uid: string;
  username?: string;
  displayName: string;
  avatarUrl?: string;
  role: UserRole;
  updatedAt: Timestamp;
}

export interface Project {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  description?: string;
  deadline?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ProjectMember {
  id: string;
  projectId: string;
  userId: string;
  displayName: string;
  avatarUrl?: string;
  role: ProjectMemberRole;
  addedAt: Timestamp;
}

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  description?: string;
  dueDate?: string;
  projectId: string;
  assigneeId: string;
  assigneeName: string;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Comment {
  id: string;
  content: string;
  createdAt: Timestamp;
  taskId: string;
  projectId: string;
  userId: string;
  userName: string;
  userAvatar?: string;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
  description?: string;
  projectId: string;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface TaskTag {
  id: string;
  taskId: string;
  tagId: string;
  projectId: string;
  createdBy: string;
  createdAt: Timestamp;
}

export const TASK_STATUS_META: Record<TaskStatus, { label: string; toneClass: string }> = {
  todo: {
    label: 'To Do',
    toneClass: 'text-slate-600 dark:text-slate-400',
  },
  in_progress: {
    label: 'In Progress',
    toneClass: 'text-blue-700 dark:text-blue-400',
  },
  in_review: {
    label: 'In Review',
    toneClass: 'text-amber-700 dark:text-amber-400',
  },
  done: {
    label: 'Done',
    toneClass: 'text-emerald-700 dark:text-emerald-400',
  },
  archived: {
    label: 'Archived',
    toneClass: 'text-slate-500 dark:text-slate-500',
  },
};

export type DemoCurrency = 'MXN' | 'USD' | 'EUR';
export type DemoTradeSide = 'buy' | 'sell';
export type DemoTradeStatus = 'open' | 'closed';
export type TradeCloseReason =
  | 'manual'
  | 'stop_loss'
  | 'take_profit'
  | 'pot_stop_loss'
  | 'pot_take_profit';

export interface DemoAccount {
  userId: string;
  currency: DemoCurrency;
  balance: number;
  updatedAt: Timestamp;
}

export interface DemoTrade {
  id: string;
  userId: string;
  symbol: string;
  symbolName: string;
  side: DemoTradeSide;
  stake: number;
  currency: DemoCurrency;
  entryPrice: number;
  closePrice?: number;
  pnl?: number;
  stopLoss?: number;
  takeProfit?: number;
  status: DemoTradeStatus;
  closeReason?: TradeCloseReason;
  openedAt: Timestamp;
  closedAt?: Timestamp;
}

export type PaymentRailMethod = 'debit_card' | 'credit_card' | 'bitcoin' | 'spei';

export type RoomActivityType =
  | 'transfer'
  | 'pot_deposit'
  | 'pot_split'
  | 'pot_limit'
  | 'pot_withdraw_request'
  | 'pot_withdraw_cancel'
  | 'pot_withdraw'
  | 'deposit'
  | 'withdraw';
export type RoomActivitySource =
  | 'profit'
  | 'balance'
  | 'pot'
  | 'auto_sl'
  | 'auto_tp'
  | PaymentRailMethod;
export type PotWithdrawMode = 'split_even' | 'to_requester';

export interface TradingRoom {
  roomId: string;
  name: string;
  createdBy: string;
  currency: DemoCurrency;
  potBalance: number;
  potStopLoss?: number;
  potTakeProfit?: number;
  potLimitsEnabled?: boolean;
  potAutoDepositPercent?: number;
  potAutoTriggeredReason?: 'stop_loss' | 'take_profit';
  potAutoTriggeredAt?: Timestamp;
  potWithdrawRequestedBy?: string;
  potWithdrawRequestedByName?: string;
  potWithdrawAmount?: number;
  potWithdrawMode?: PotWithdrawMode;
  potWithdrawApprovals?: string[];
  potWithdrawRequestedAt?: Timestamp;
  memberIds: string[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface RoomMember {
  roomId: string;
  userId: string;
  displayName: string;
  avatarUrl?: string;
  currency: DemoCurrency;
  balance: number;
  realizedProfit: number;
  totalContributedToPot: number;
  activeSymbol: string;
  joinedAt: Timestamp;
  updatedAt: Timestamp;
}

export interface RoomTrade {
  id: string;
  roomId: string;
  userId: string;
  userName: string;
  symbol: string;
  symbolName: string;
  side: DemoTradeSide;
  stake: number;
  currency: DemoCurrency;
  entryPrice: number;
  closePrice?: number;
  pnl?: number;
  stopLoss?: number;
  takeProfit?: number;
  status: DemoTradeStatus;
  closeReason?: TradeCloseReason;
  openedAt: Timestamp;
  closedAt?: Timestamp;
}

export interface RoomActivity {
  id: string;
  roomId: string;
  type: RoomActivityType;
  fromUserId: string;
  fromUserName: string;
  toUserId?: string;
  toUserName?: string;
  amount: number;
  currency: DemoCurrency;
  source?: RoomActivitySource;
  note?: string;
  createdAt: Timestamp;
}

