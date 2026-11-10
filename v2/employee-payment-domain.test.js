'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPaymentRows, cashDue, maxAdvanceApplication, paymentPlan, selectedAdvanceLimit, splitAllocation } = require('./employee-payment-domain');

const calcJob = job => ({ empBalance: job.current, potentialEmpBalance: job.potential });
const calcHW = item => ({ empBalance: item.current, potentialEmpBalance: item.potential });

test('builds employee payment rows while excluding historical jobs', () => {
  const rows = buildPaymentRows({
    jobs: [
      { id: 'current-job', name: 'Current Job', employeeId: 'emp', current: 25, potential: 50 },
      { id: 'legacy-job', name: 'Legacy Job', employeeId: 'emp', current: 100, potential: 100 },
      { id: 'other-job', name: 'Other Job', employeeId: 'other', current: 80, potential: 80 }
    ],
    homewatch: [{ id: 'service-1', name: 'Service', employeeId: 'emp', current: 10, potential: 15 }],
    employeeId: 'emp',
    isHistoricalJob: job => job.id === 'legacy-job',
    calcJob,
    calcHW
  });
  assert.deepEqual(rows, [
    { id: 'sp_job_current-job', label: 'Current Job', kind: 'job', currentBalance: 25, potentialBalance: 50 },
    { id: 'sp_hw_service-1', label: 'Service', kind: 'hw', currentBalance: 10, potentialBalance: 15 }
  ]);
});

test('builds a rounded payment plan and total from payment rows', () => {
  const result = paymentPlan([
    { id: 'one', potentialBalance: 10.126 },
    { id: 'two', potentialBalance: -2.125 }
  ], 3);
  assert.deepEqual(result, {
    rows: [
      { id: 'one', potentialBalance: 10.126, payoutTarget: 10.13 },
      { id: 'two', potentialBalance: -2.125, payoutTarget: -2.13 }
    ],
    positivePay: 10.13,
    negativePay: 2.13,
    grossPay: 8,
    advanceBalance: 3,
    payoutTotal: 5
  });
});

test('calculates cash due after applying an employee-level advance to selected work', () => {
  assert.deepEqual(cashDue(358.28, 200, 358.28), {
    advanceApplied: 200,
    netCashDue: 158.28
  });
  assert.deepEqual(cashDue(134.38, 200, 0), {
    advanceApplied: 0,
    netCashDue: 134.38
  });
});

test('limits an advance application to the amount of selected work not covered by cash', () => {
  assert.equal(maxAdvanceApplication(400, 507.21, 407.21), 100);
  assert.equal(maxAdvanceApplication(400, 507.21, 0), 400);
  assert.equal(maxAdvanceApplication(400, 507.21, 600), 0);
});

test('does not apply an existing advance unless explicitly enabled', () => {
  assert.equal(selectedAdvanceLimit({ enabled: false, available: 1800, requested: 1800 }), 0);
  assert.equal(selectedAdvanceLimit({ enabled: true, available: 1800, requested: 500 }), 500);
  assert.equal(selectedAdvanceLimit({ enabled: true, available: 300, requested: 500 }), 300);
});

test('splits an over-balance payment into owed and advance records', () => {
  assert.deepEqual(splitAllocation(1000, 500, 'advance'), [
    { amount: 500, payType: '' },
    { amount: 500, payType: 'advance' }
  ]);
  assert.deepEqual(splitAllocation(1000, 500, 'final'), [
    { amount: 500, payType: 'final' },
    { amount: 500, payType: 'advance' }
  ]);
});

test('does not split adjustments or zero-balance advances', () => {
  assert.deepEqual(splitAllocation(-100, 500, 'adjustment'), [{ amount: -100, payType: 'adjustment' }]);
  assert.deepEqual(splitAllocation(100, 0, ''), [{ amount: 100, payType: '' }]);
});

test('keeps ordinary payments as one record when they do not exceed owed balance', () => {
  assert.deepEqual(splitAllocation(100, 500, 'final'), [{ amount: 100, payType: 'final' }]);
});
