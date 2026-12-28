const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../compliance-engine.js');

test('识别常见敏感信息并验证身份证校验位', () => {
  assert.equal(engine.detectSensitiveType('13800138000'), 'phone');
  assert.equal(engine.detectSensitiveType('+86 138-0013-8000'), 'phone');
  assert.equal(engine.detectSensitiveType('person@example.com'), 'email');
  assert.equal(engine.detectSensitiveType('11010519491231002X'), 'idCard');
  assert.equal(engine.detectSensitiveType('110105194912310021'), null);
  assert.equal(engine.detectSensitiveType('普通文本'), null);
});

test('分析敏感字段、缺失值和完全重复行', () => {
  const rows = [
    { 手机号: '13800138000', 邮箱: 'a@example.com', 部门: '研发', 工资: '12000' },
    { 手机号: '13900139000', 邮箱: '', 部门: '市场', 工资: '13000' },
    { 手机号: '13800138000', 邮箱: 'a@example.com', 部门: '研发', 工资: '12000' }
  ];
  const snapshot = JSON.stringify(rows);
  const result = engine.analyze(rows, ['手机号', '邮箱', '部门', '工资']);

  assert.equal(result.summary.totalRows, 3);
  assert.equal(result.summary.sensitiveColumns, 2);
  assert.equal(result.summary.missingCells, 1);
  assert.equal(result.summary.duplicateRows, 1);
  assert.equal(result.summary.sensitiveCells, 5);
  assert.ok(result.findings.some((finding) => finding.title.includes('手机号')));
  assert.ok(result.findings.some((finding) => finding.title.includes('缺失值')));
  assert.ok(result.findings.some((finding) => finding.title.includes('完全重复')));
  assert.equal(JSON.stringify(rows), snapshot, '分析过程不应修改原始数据');
});

test('识别数值离群点但不将其直接判定为错误', () => {
  const rows = [10, 11, 12, 13, 14, 15, 500].map((金额) => ({ 金额 }));
  const result = engine.analyze(rows, ['金额']);
  const profile = result.profiles[0];
  const finding = result.findings.find((item) => item.title.includes('离群点'));

  assert.equal(profile.kind, 'numeric');
  assert.equal(profile.outliers, 1);
  assert.match(finding.detail, /可能反映真实业务/);
  assert.match(finding.recommendation, /不建议直接删除/);
});

test('字段名触发脱敏时，即使值格式不完整也不原样展示', () => {
  assert.equal(engine.maskValue('13800138000', '联系电话'), '138****8000');
  assert.equal(engine.maskValue('person@example.com', '邮箱'), 'p***@example.com');
  assert.equal(engine.maskValue('11010519491231002X', '身份证号'), '110105********002X');
  assert.equal(engine.maskValue('13800123', '手机号'), '138****0123');
  assert.equal(engine.maskValue('普通内容', '备注'), '普通内容');
  assert.equal(engine.maskValue('', '手机号'), '');
});

test('重复表头之外的分析结果包含分布和字段画像', () => {
  const result = engine.analyze([{ A: 'x', B: '' }], ['A', 'B']);
  assert.equal(result.profiles.length, 2);
  assert.equal(result.profiles[1].kind, 'empty');
  assert.equal(result.summary.totalColumns, 2);
  assert.deepEqual(result.sensitiveDistribution, []);
  assert.equal(result.summary.score <= 100 && result.summary.score >= 0, true);
});
