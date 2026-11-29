// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { db } from '../src/db/db';
import { LedgerRepository } from '../src/db/repository';
import { CloudSyncService } from '../src/db/supabase';
import { useAppStore } from '../src/store/useAppStore';
import {
  computeCashFlowSummary,
  computeBudgetProgress,
  getCurrentMonthKey,
  getRecentMonths,
} from '../src/utils/analytics';
import { AnalyticsView } from '../src/components/analytics/AnalyticsView';
import { Account, Budget, Category, Transaction } from '@contracts/api';

describe('Monthly Budgets & Cash-Flow Analytics Suite', () => {
  const monthKey = getCurrentMonthKey();

  const sampleAccounts: Account[] = [
    {
      id: 'acc-usd',
      userId: 'usr-1',
      name: 'Main USD',
      type: 'bank',
      currency: 'USD',
      initialBalance: 100000,
      currentBalance: 100000,
      color: '#18181B',
      icon: 'Landmark',
      isArchived: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'acc-khr',
      userId: 'usr-1',
      name: 'ABA KHR',
      type: 'bank',
      currency: 'KHR',
      initialBalance: 500000,
      currentBalance: 500000,
      color: '#3B82F6',
      icon: 'Wallet',
      isArchived: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const sampleCategories: Category[] = [
    {
      id: 'cat-food',
      userId: 'usr-1',
      name: 'Food & Dining',
      type: 'expense',
      icon: 'Utensils',
      color: '#EF4444',
      order: 1,
      isSystem: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'cat-transport',
      userId: 'usr-1',
      name: 'Transport',
      type: 'expense',
      icon: 'Car',
      color: '#3B82F6',
      order: 2,
      isSystem: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'cat-salary',
      userId: 'usr-1',
      name: 'Salary',
      type: 'income',
      icon: 'Briefcase',
      color: '#10B981',
      order: 3,
      isSystem: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  beforeEach(async () => {
    await db.accounts.clear();
    await db.categories.clear();
    await db.transactions.clear();
    await db.budgets.clear();
    await db.syncQueue.clear();
    await db.settings.clear();

    useAppStore.setState({
      isPrivacyMode: false,
      language: 'en',
      activeTab: 'analytics',
      userProfile: {
        id: 'usr-1',
        name: 'Test User',
        email: 'test@apex.dev',
        currency: 'USD',
        pinCode: '1234',
        isLoggedIn: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('Pure Analytics & Budget Math Engine', () => {
    it('excludes transfers, attributes splits accurately, and isolates currencies', () => {
      const transactions: Transaction[] = [
        {
          id: 'tx-inc',
          userId: 'usr-1',
          type: 'income',
          amount: 100000, // $1,000.00
          date: `${monthKey}-05`,
          accountId: 'acc-usd',
          categoryId: 'cat-salary',
          merchant: 'Employer',
          tags: [],
          paymentMethod: 'bank_transfer',
          status: 'cleared',
          createdAt: '2026-01-05T00:00:00.000Z',
          updatedAt: '2026-01-05T00:00:00.000Z',
        },
        {
          id: 'tx-split',
          userId: 'usr-1',
          type: 'expense',
          amount: 12000, // $120.00 split: $80 Food + $40 Transport
          date: `${monthKey}-10`,
          accountId: 'acc-usd',
          categoryId: 'cat-food',
          merchant: 'Supermarket',
          tags: [],
          paymentMethod: 'debit_card',
          status: 'cleared',
          splits: [
            { id: 'sp-1', categoryId: 'cat-food', amount: 8000 },
            { id: 'sp-2', categoryId: 'cat-transport', amount: 4000 },
          ],
          createdAt: '2026-01-10T00:00:00.000Z',
          updatedAt: '2026-01-10T00:00:00.000Z',
        },
        {
          id: 'tx-transfer',
          userId: 'usr-1',
          type: 'transfer',
          amount: 50000, // $500.00 transfer must NOT count as spending or income
          date: `${monthKey}-12`,
          accountId: 'acc-usd',
          toAccountId: 'acc-khr',
          merchant: 'Self Transfer',
          tags: [],
          paymentMethod: 'bank_transfer',
          status: 'cleared',
          createdAt: '2026-01-12T00:00:00.000Z',
          updatedAt: '2026-01-12T00:00:00.000Z',
        },
        {
          id: 'tx-khr-exp',
          userId: 'usr-1',
          type: 'expense',
          amount: 40000, // 40,000 KHR isolated from USD
          date: `${monthKey}-15`,
          accountId: 'acc-khr',
          categoryId: 'cat-food',
          merchant: 'Local Cafe',
          tags: [],
          paymentMethod: 'e_wallet',
          status: 'cleared',
          createdAt: '2026-01-15T00:00:00.000Z',
          updatedAt: '2026-01-15T00:00:00.000Z',
        },
      ];

      const usdSummary = computeCashFlowSummary(
        transactions,
        sampleAccounts,
        sampleCategories,
        {
          months: [monthKey],
          trendMonths: getRecentMonths(monthKey, 3),
          currency: 'USD',
        },
        'en'
      );

      expect(usdSummary.totalIncome).toBe(100000);
      expect(usdSummary.totalExpense).toBe(12000);
      expect(usdSummary.netCashFlow).toBe(88000);
      expect(usdSummary.savingsRate).toBe(88);
      expect(usdSummary.transactionCount).toBe(2); // income + split expense; transfer + KHR excluded
      expect(usdSummary.monthlyTrend).toHaveLength(3);

      const foodRow = usdSummary.categoryBreakdown.find((c) => c.categoryId === 'cat-food');
      const transportRow = usdSummary.categoryBreakdown.find((c) => c.categoryId === 'cat-transport');
      expect(foodRow?.amount).toBe(8000);
      expect(transportRow?.amount).toBe(4000);

      const khrSummary = computeCashFlowSummary(
        transactions,
        sampleAccounts,
        sampleCategories,
        {
          months: [monthKey],
          currency: 'KHR',
        },
        'en'
      );
      expect(khrSummary.totalIncome).toBe(0);
      expect(khrSummary.totalExpense).toBe(40000);
      expect(khrSummary.savingsRate).toBe(0);
    });

    it('applies month-specific override over recurring budget and flags ok/warning/over statuses', () => {
      const budgets: Budget[] = [
        {
          id: 'bgt-food-rec',
          categoryId: 'cat-food',
          month: 'recurring',
          currency: 'USD',
          amount: 20000, // $200.00 recurring
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'bgt-food-override',
          categoryId: 'cat-food',
          month: monthKey,
          currency: 'USD',
          amount: 10000, // $100.00 month-specific override takes precedence
          createdAt: '2026-01-02T00:00:00.000Z',
          updatedAt: '2026-01-03T00:00:00.000Z',
        },
        {
          id: 'bgt-transport-rec',
          categoryId: 'cat-transport',
          month: 'recurring',
          currency: 'USD',
          amount: 5000, // $50.00 limit
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ];

      const transactions: Transaction[] = [
        {
          id: 'tx-over',
          type: 'expense',
          amount: 12500, // $125.00 > $100 override => over
          date: `${monthKey}-08`,
          accountId: 'acc-usd',
          categoryId: 'cat-food',
          merchant: 'Steakhouse',
          tags: [],
          paymentMethod: 'debit_card',
          status: 'cleared',
          createdAt: '2026-01-08T00:00:00.000Z',
          updatedAt: '2026-01-08T00:00:00.000Z',
        },
        {
          id: 'tx-warn',
          type: 'expense',
          amount: 4200, // $42.00 / $50.00 = 84% => warning
          date: `${monthKey}-09`,
          accountId: 'acc-usd',
          categoryId: 'cat-transport',
          merchant: 'Grab',
          tags: [],
          paymentMethod: 'e_wallet',
          status: 'cleared',
          createdAt: '2026-01-09T00:00:00.000Z',
          updatedAt: '2026-01-09T00:00:00.000Z',
        },
      ];

      const overview = computeBudgetProgress(budgets, transactions, sampleAccounts, sampleCategories, {
        month: monthKey,
        currency: 'USD',
      });

      expect(overview.items).toHaveLength(2);
      expect(overview.totalBudgeted).toBe(15000);
      expect(overview.totalSpent).toBe(16700);

      const foodItem = overview.items.find((i) => i.budget.categoryId === 'cat-food');
      expect(foodItem?.budget.id).toBe('bgt-food-override');
      expect(foodItem?.status).toBe('over');
      expect(foodItem?.remaining).toBe(-2500);
      expect(foodItem?.percentUsed).toBe(125);

      const transportItem = overview.items.find((i) => i.budget.categoryId === 'cat-transport');
      expect(transportItem?.status).toBe('warning');
      expect(transportItem?.remaining).toBe(800);
      expect(transportItem?.percentUsed).toBe(84);
    });
  });

  describe('Repository Persistence, Outbox Queue & Account Switching Isolation', () => {
    it('queues budget upsert and delete operations when cloud push fails offline and clears on user switch', async () => {
      vi.spyOn(CloudSyncService, 'isConfigured').mockReturnValue(true);
      const syncBudgetSpy = vi
        .spyOn(CloudSyncService, 'syncBudget')
        .mockResolvedValue({ success: false, error: 'Offline' });
      vi.spyOn(CloudSyncService, 'deleteCloudBudget').mockResolvedValue({
        success: false,
        error: 'Offline',
      });

      const budget: Budget = {
        id: 'bgt-test-1',
        userId: 'usr-1',
        categoryId: 'cat-food',
        month: 'recurring',
        currency: 'USD',
        amount: 30000,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      };

      await LedgerRepository.saveBudget(budget);

      const stored = await db.budgets.get('bgt-test-1');
      expect(stored?.amount).toBe(30000);

      const queueAfterSave = await db.syncQueue.toArray();
      expect(
        queueAfterSave.some(
          (q) => q.table === 'budgets' && q.operation === 'upsert' && q.entityId === 'bgt-test-1'
        )
      ).toBe(true);

      // When network push succeeds later, queue entry is cleared
      syncBudgetSpy.mockResolvedValueOnce({ success: true });
      await LedgerRepository.saveBudget(budget);
      const queueAfterOnlineSync = await db.syncQueue.toArray();
      expect(
        queueAfterOnlineSync.some((q) => q.table === 'budgets' && q.entityId === 'bgt-test-1')
      ).toBe(false);

      // Delete offline queues a 'delete' outbox record
      await LedgerRepository.deleteBudget('bgt-test-1');
      expect(await db.budgets.get('bgt-test-1')).toBeUndefined();
      const queueAfterDelete = await db.syncQueue.toArray();
      expect(
        queueAfterDelete.some(
          (q) => q.table === 'budgets' && q.operation === 'delete' && q.entityId === 'bgt-test-1'
        )
      ).toBe(true);

      // Switching device from User 1 to User 2 wipes local budgets
      await CloudSyncService.prepareDeviceForUser('usr-1');
      await LedgerRepository.saveBudget({ ...budget, id: 'bgt-test-2' });
      expect(await db.budgets.count()).toBe(1);
      await CloudSyncService.prepareDeviceForUser('usr-2');
      expect(await db.budgets.count()).toBe(0);
    });
  });

  describe('AnalyticsView & BudgetModal UI Integration', () => {
    it('renders live KPI metrics, creates a budget, and deletes it via ConfirmModal', async () => {
      vi.spyOn(CloudSyncService, 'isConfigured').mockReturnValue(false);
      const nativeConfirmSpy = vi.spyOn(window, 'confirm');

      await db.accounts.bulkPut(sampleAccounts);
      await db.categories.bulkPut(sampleCategories);
      await db.transactions.bulkPut([
        {
          id: 'tx-ui-inc',
          userId: 'usr-1',
          type: 'income',
          amount: 100000,
          date: `${monthKey}-02`,
          accountId: 'acc-usd',
          categoryId: 'cat-salary',
          merchant: 'Payroll',
          tags: [],
          paymentMethod: 'bank_transfer',
          status: 'cleared',
          createdAt: '2026-01-02T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
        {
          id: 'tx-ui-exp',
          userId: 'usr-1',
          type: 'expense',
          amount: 32000,
          date: `${monthKey}-05`,
          accountId: 'acc-usd',
          categoryId: 'cat-food',
          merchant: 'Grocery',
          tags: [],
          paymentMethod: 'debit_card',
          status: 'cleared',
          createdAt: '2026-01-05T00:00:00.000Z',
          updatedAt: '2026-01-05T00:00:00.000Z',
        },
        {
          id: 'tx-ui-xfr',
          userId: 'usr-1',
          type: 'transfer',
          amount: 50000,
          date: `${monthKey}-06`,
          accountId: 'acc-usd',
          toAccountId: 'acc-khr',
          merchant: 'Transfer',
          tags: [],
          paymentMethod: 'bank_transfer',
          status: 'cleared',
          createdAt: '2026-01-06T00:00:00.000Z',
          updatedAt: '2026-01-06T00:00:00.000Z',
        },
      ]);

      render(<AnalyticsView />);

      // KPIs should exclude $500 transfer
      await waitFor(() => {
        expect(screen.getByText('$1,000.00')).toBeTruthy();
        expect(screen.getAllByText('$320.00').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByText('+$680.00')).toBeTruthy();
        expect(screen.getByText('68%')).toBeTruthy();
      });

      // Open BudgetModal from empty-state Set Budget button
      const setBudgetButtons = screen.getAllByRole('button', { name: /Set Budget/i });
      fireEvent.click(setBudgetButtons[0]);

      const limitInput = await screen.findByLabelText(/Budget Limit/i);
      fireEvent.change(limitInput, { target: { value: '500' } });

      fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));

      await waitFor(async () => {
        const savedBudgets = await db.budgets.toArray();
        expect(savedBudgets).toHaveLength(1);
        expect(savedBudgets[0].amount).toBe(50000);
        expect(savedBudgets[0].categoryId).toBe('cat-food');
      });

      // Click the newly rendered budget row to edit & delete via in-app ConfirmModal
      const budgetCardBtn = await screen.findByText(/On Track · 64%/i);
      fireEvent.click(budgetCardBtn);

      const deleteBtn = await screen.findByRole('button', { name: /^Delete$/i });
      fireEvent.click(deleteBtn);

      // ConfirmModal should appear (no browser confirm dialog)
      const confirmTitle = await screen.findByText('Delete Budget');
      expect(confirmTitle).toBeTruthy();
      expect(nativeConfirmSpy).not.toHaveBeenCalled();

      // Click the ConfirmModal action button (the second Delete button in portal)
      const allDeleteBtns = screen.getAllByRole('button', { name: /^Delete$/i });
      fireEvent.click(allDeleteBtns[allDeleteBtns.length - 1]);

      await waitFor(async () => {
        const count = await db.budgets.count();
        expect(count).toBe(0);
      });
    });
  });
});
