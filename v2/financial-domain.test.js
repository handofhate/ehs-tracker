const test = require('node:test');
const assert = require('node:assert/strict');
const {
  calcHomewatch,
  calcJob,
  calcSplit,
  isCollectedBillingItem,
  milestoneAmount,
  milestonePercent,
  milestoneTarget
} = require('./financial-domain');

const settings = { feeRate: 0.1, txnFee: 2, debtOwnerShare: 0.5 };
const employee = { id: 'employee-1', empShare: 0.66 };

test('calculates split fees and shares with rounding', () => {
  assert.deepEqual(calcSplit(100, { empShare: 0.66, feeRate: 0.1, txnFee: 2, txnCount: 1 }), {
    totalFees: 12,
    netRevenue: 88,
    empOwed: 58.08,
    ownerOwed: 29.92
  });
});

test('calculates quoted jobs with collected billing, pending balance, materials, tips, and advances', () => {
  const job = {
    id: 'job-1',
    quote: 1000,
    milestones: [{ id: 'milestone-1', pct: 100, status: 'paid' }],
    addOns: [{ id: 'addon-1', amount: 100, status: 'pending' }],
    subtractions: [{ id: 'credit-1', amount: 20, status: 'pending' }],
    materials: [
      { who: 'owner', costAmount: 100, chargeAmount: 0 },
      { who: 'emp', costAmount: 50, chargeAmount: 0 }
    ],
    tips: [{ amount: 10 }],
    advances: [{ amount: 100 }],
    fees: [{ amount: 5 }],
    workCompleted: true,
    jobType: 'quoted',
    repaymentMode: false
  };
  const result = calcJob(job, { employee, settings, debtPayments: [{ linkedJobId: 'job-1', amount: 20 }] });

  assert.equal(result.contractTotal, 1080);
  assert.equal(result.collectedGross, 1000);
  assert.equal(result.pendingGross, 80);
  assert.equal(result.totalFees, 107);
  assert.equal(result.netRevenue, 893);
  assert.equal(result.totalMats, 150);
  assert.equal(result.profitPool, 743);
  assert.equal(result.empTotalOwed, 550.38);
  assert.equal(result.advancesPaid, 100);
  assert.equal(result.linkedDebtPaid, 20);
  assert.equal(result.empBalance, 430.38);
  assert.equal(result.outstanding, 80);
  assert.equal(result.projectedGross, 1080);
  assert.equal(result.projectedFees, 117);
  assert.equal(result.potentialEmpBalance, 476.58);
});

test('uses amount-based milestones and recognizes paid billing states', () => {
  const job = { quote: 500, milestoneBasis: 'amount' };
  const milestone = { amount: 125, billingState: 'paid' };
  assert.equal(milestoneAmount(job, milestone), 125);
  assert.equal(milestonePercent(job, milestone), 25);
  assert.equal(isCollectedBillingItem(milestone), true);
  assert.equal(isCollectedBillingItem({ status: 'pending' }), false);
});

test('uses the full original unified client charge for percentage milestones', () => {
  const job = {
    id: 'unified-milestone-job',
    createdVia: 'unified-v2',
    quote: 2000,
    unifiedLines: [
      { id: 'labor', type: 'fixed', amount: 2000 },
      { id: 'base-material', type: 'material', amount: 800, billClient: true },
      { id: 'later-addition', type: 'other', amount: 485, unifiedAddition: true }
    ],
    milestoneBasis: 'percent',
    milestones: [
      { pct: 50, status: 'collected' },
      { pct: 50, status: 'pending' }
    ],
    addOns: [
      { amount: 800, status: 'pending', chargeType: 'materials', sourceItemId: 'base-material' },
      { amount: 485, status: 'pending', chargeType: 'other' }
    ],
    materials: [{ who: 'emp', costAmount: 434, chargeAmount: 800 }],
    subtractions: [],
    tips: [],
    advances: [],
    fees: [],
    workCompleted: false,
    jobType: 'quoted'
  };

  assert.equal(milestoneTarget(job), 2800);
  assert.equal(milestoneAmount(job, job.milestones[0]), 1400);
  assert.equal(milestonePercent(job, { pct: 50 }), 50);

  const result = calcJob(job, { employee, settings: { feeRate: 0, txnFee: 0 }, debtPayments: [] });
  assert.equal(result.collectedGross, 1400);
  assert.equal(result.pendingGross, 1885);
  assert.equal(result.contractTotal, 3285);
  assert.equal(result.outstanding, 1885);
});

test('holds employee pay while preserving owner-side financial calculations', () => {
  const job = {
    id: 'held-job',
    quote: 1000,
    milestones: [{ pct: 100, status: 'collected' }],
    tips: [{ amount: 25 }],
    advances: [{ amount: 50 }],
    fees: [],
    materials: [],
    addOns: [],
    subtractions: [],
    workCompleted: false,
    jobType: 'quoted'
  };
  const result = calcJob(job, { employee, settings: { feeRate: 0, txnFee: 0 }, debtPayments: [] });

  assert.equal(result.ownerProfit, 340);
  assert.equal(result.empTotalOwed, 0);
  assert.equal(result.potentialEmpTotalOwed, 0);
  assert.equal(result.empBalance, -50);
});

test('lets unified-v2 held jobs reimburse employee materials without releasing work pay', () => {
  const job = {
    id: 'held-reimbursement-job',
    createdVia: 'unified-v2',
    quote: 1000,
    milestones: [{ pct: 100, status: 'collected' }],
    tips: [{ amount: 25 }],
    advances: [],
    fees: [],
    materials: [{ who: 'emp', costAmount: 75, chargeAmount: 0 }],
    addOns: [],
    subtractions: [],
    workCompleted: false,
    jobType: 'quoted'
  };
  const result = calcJob(job, { employee, settings: { feeRate: 0, txnFee: 0 }, debtPayments: [] });

  assert.equal(result.ownerProfit, 314.5);
  assert.equal(result.employeeWorkPay, 0);
  assert.equal(result.employeeReimbursement, 75);
  assert.equal(result.empTotalOwed, 75);
  assert.equal(result.potentialEmpTotalOwed, 75);
  assert.equal(result.potentialEmpBalance, 75);

  const afterWorkCompletes = calcJob({ ...job, workCompleted: true }, {
    employee,
    settings: { feeRate: 0, txnFee: 0 },
    debtPayments: []
  });
  assert.equal(afterWorkCompletes.employeeWorkPay, 635.5);
  assert.equal(afterWorkCompletes.employeeReimbursement, 75);
  assert.equal(afterWorkCompletes.potentialEmpTotalOwed, 710.5);
});

test('does not add early material reimbursement behavior to held legacy jobs', () => {
  const job = {
    id: 'held-legacy-reimbursement-job',
    createdVia: 'legacy',
    quote: 1000,
    milestones: [{ pct: 100, status: 'collected' }],
    materials: [{ who: 'emp', costAmount: 75, chargeAmount: 0 }],
    tips: [],
    advances: [],
    fees: [],
    addOns: [],
    subtractions: [],
    workCompleted: false,
    jobType: 'quoted'
  };
  const result = calcJob(job, { employee, settings: { feeRate: 0, txnFee: 0 }, debtPayments: [] });

  assert.equal(result.employeeReimbursement, 0);
  assert.equal(result.empTotalOwed, 0);
  assert.equal(result.potentialEmpBalance, 0);
});

test('calculates hourly jobs from logged hours, hourly additions, and material charges', () => {
  const job = {
    id: 'hourly-job',
    jobType: 'hourly',
    hourlyRate: 50,
    hours: [{ hours: 3 }],
    addOns: [{ isHours: true, amount: 100, status: 'pending' }],
    materials: [{ who: 'owner', costAmount: 15, chargeAmount: 20 }],
    hourlyStatus: 'paid',
    fees: [],
    tips: [],
    advances: [],
    subtractions: []
  };
  const result = calcJob(job, { employee, settings, debtPayments: [] });

  assert.equal(result.contractTotal, 270);
  assert.equal(result.collectedGross, 270);
  assert.equal(result.pendingGross, 0);
  assert.equal(result.totalFees, 29);
  assert.equal(result.totalHours, 3);
  assert.equal(result.totalMats, 15);
  assert.equal(result.empBalance, 149.16);
});

test('calculates repayment-mode debt contribution with the adjusted owner share', () => {
  const job = {
    id: 'repayment-job',
    quote: 1000,
    milestones: [{ pct: 100, status: 'collected' }],
    addOns: [], subtractions: [], materials: [], tips: [], advances: [], fees: [],
    workCompleted: true,
    repaymentMode: true,
    jobType: 'quoted'
  };
  const result = calcJob(job, {
    employee,
    settings: { feeRate: 0, txnFee: 0, debtOwnerShare: 0.5 },
    debtPayments: []
  });

  assert.equal(result.empProfit, 500);
  assert.equal(result.ownerProfit, 500);
  assert.equal(result.debtContribution, 160);
});

test('falls back to the normal split when the one-off debt is inactive', () => {
  const job = {
    id: 'inactive-repayment-job',
    quote: 1000,
    milestones: [{ pct: 100, status: 'collected' }],
    addOns: [], subtractions: [], materials: [], tips: [], advances: [], fees: [],
    workCompleted: true,
    repaymentMode: true,
    jobType: 'quoted'
  };
  const result = calcJob(job, {
    employee,
    settings: { debtOriginal: 0, feeRate: 0, txnFee: 0, debtOwnerShare: 0.5 },
    debtPayments: []
  });

  assert.equal(result.empProfit, 660);
  assert.equal(result.ownerProfit, 340);
  assert.equal(result.debtContribution, 0);
});

test('calculates homewatch balances using collected and pending payments', () => {
  const homewatch = {
    id: 'hw-1',
    payments: [
      { amount: 100, status: 'collected' },
      { amount: 50, status: 'pending' }
    ],
    advances: [{ amount: 20 }]
  };
  const result = calcHomewatch(homewatch, {
    employee,
    settings,
    debtPayments: [{ linkedHWId: 'hw-1', amount: 10 }]
  });

  assert.equal(result.collectedGross, 100);
  assert.equal(result.pendingGross, 50);
  assert.equal(result.totalFees, 12);
  assert.equal(result.empOwed, 58.08);
  assert.equal(result.empBalance, 28.08);
  assert.equal(result.potentialEmpBalance, 56.46);
});

test('uses the locked job fee snapshot for historical and projected totals', () => {
  const job = {
    id: 'fee-setting-job',
    quote: 100,
    milestones: [
      { pct: 50, status: 'collected' },
      { pct: 50, status: 'pending' }
    ],
    addOns: [], subtractions: [], materials: [], tips: [], advances: [], fees: [],
    workCompleted: true,
    repaymentMode: false,
    jobType: 'quoted',
    feeConfig: { feeRate: 0.10, txnFee: 2, lockedAt: '2026-01-01', source: 'migration' }
  };

  const result = calcJob(job, {
    employee,
    settings: { feeRate: 0.20, txnFee: 5 },
    debtPayments: []
  });

  assert.equal(result.totalFees, 7);
  assert.equal(result.projectedFees, 14);
});

test('charges one fixed transaction fee for each separate job invoice', () => {
  const job = {
    id: 'multi-invoice-job',
    quote: 200,
    milestones: [
      { pct: 50, status: 'collected' },
      { pct: 50, status: 'collected' }
    ],
    addOns: [], subtractions: [], materials: [], tips: [], advances: [], fees: [],
    workCompleted: true,
    jobType: 'quoted',
    feeConfig: { feeRate: 0.10, txnFee: 2, lockedAt: '2026-01-01', source: 'migration' }
  };
  const result = calcJob(job, {
    employee,
    settings: { feeRate: 0.20, txnFee: 5 },
    debtPayments: []
  });

  assert.equal(result.collectedGross, 200);
  assert.equal(result.totalFees, 24);
});

test('uses each HomeWatch payment snapshot for mixed-rate recurring history', () => {
  const homewatch = {
    id: 'mixed-hw-1',
    payments: [
      { amount: 100, status: 'collected', feeConfig: { feeRate: 0.10, txnFee: 2, lockedAt: '2026-01-01' } },
      { amount: 50, status: 'pending', feeConfig: { feeRate: 0.20, txnFee: 5, lockedAt: '2026-09-25' } }
    ],
    advances: []
  };
  const result = calcHomewatch(homewatch, {
    employee,
    settings: { feeRate: 0.30, txnFee: 9 },
    debtPayments: []
  });

  assert.equal(result.totalFees, 12);
  assert.equal(result.empOwed, 58.08);
  assert.equal(result.potentialEmpBalance, 81.18);
});
