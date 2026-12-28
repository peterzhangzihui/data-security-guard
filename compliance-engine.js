(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.ComplianceEngine = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TYPE_DEFINITIONS = {
    idCard: {
      label: '身份证号',
      severity: 'high',
      recommendation: '限制身份证字段的访问权限，展示时仅保留前 6 位和后 4 位，非必要不导出。'
    },
    bankCard: {
      label: '银行卡号',
      severity: 'high',
      recommendation: '金融账户信息应按敏感个人信息管理，建议加密存储并采用脱敏展示。'
    },
    phone: {
      label: '手机号',
      severity: 'medium',
      recommendation: '确认收集与使用目的，控制共享范围，展示及导出时隐藏中间 4 位。'
    },
    email: {
      label: '电子邮箱',
      severity: 'medium',
      recommendation: '避免在无关报表中携带邮箱，外发前进行脱敏并保留必要的数据使用记录。'
    }
  };

  const HEADER_HINTS = {
    idCard: ['身份证', '证件号码', 'idcard', 'id_card', 'identitycard'],
    bankCard: ['银行卡', '银行账号', '银行账户', 'bankcard', 'bank_card', 'cardnumber'],
    phone: ['手机号', '手机号码', '联系电话', '电话号码', 'mobile', 'phone'],
    email: ['电子邮箱', '邮箱', '电子邮件', 'email', 'e-mail']
  };

  const SEVERITY_LABELS = {
    high: '高风险',
    medium: '需关注',
    low: '提示'
  };

  function text(value) {
    return value === null || value === undefined ? '' : String(value).trim();
  }

  function compact(value) {
    return text(value).replace(/[\s-]/g, '');
  }

  function headerType(header) {
    const normalized = text(header).toLowerCase().replace(/[\s()（）_-]/g, '');
    for (const [type, hints] of Object.entries(HEADER_HINTS)) {
      if (hints.some((hint) => normalized.includes(hint.replace(/[\s_-]/g, '')))) {
        return type;
      }
    }
    return null;
  }

  function isValidIdCard(value) {
    const id = compact(value).toUpperCase();
    if (!/^\d{17}[\dX]$/.test(id)) return false;

    const year = Number(id.slice(6, 10));
    const month = Number(id.slice(10, 12));
    const day = Number(id.slice(12, 14));
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
      return false;
    }

    const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    const checkCodes = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
    const sum = weights.reduce((total, weight, index) => total + Number(id[index]) * weight, 0);
    return checkCodes[sum % 11] === id[17];
  }

  function isValidBankCard(value) {
    const card = compact(value);
    if (!/^\d{13,19}$/.test(card)) return false;

    let sum = 0;
    let double = false;
    for (let index = card.length - 1; index >= 0; index -= 1) {
      let digit = Number(card[index]);
      if (double) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }
      sum += digit;
      double = !double;
    }
    return sum % 10 === 0;
  }

  function detectSensitiveType(value) {
    const raw = text(value);
    const normalized = compact(raw);
    if (!normalized) return null;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(raw)) return 'email';
    if (/^(?:\+?86)?1[3-9]\d{9}$/.test(normalized)) return 'phone';
    if (isValidIdCard(normalized)) return 'idCard';
    if (isValidBankCard(normalized)) return 'bankCard';
    return null;
  }

  function maskGeneric(value) {
    const raw = text(value);
    if (!raw) return '';
    if (raw.length === 1) return '*';
    if (raw.length <= 4) return `${raw[0]}***`;
    return `${raw.slice(0, 2)}***${raw.slice(-2)}`;
  }

  function maskValue(value, header) {
    const raw = text(value);
    if (!raw) return '';
    const normalized = compact(raw);
    const type = detectSensitiveType(raw) || headerType(header);

    if (type === 'email') {
      const parts = raw.split('@');
      if (parts.length === 2) return `${parts[0][0] || '*'}***@${parts[1]}`;
    }
    if (type === 'phone' && raw.length <= 20) {
      const digits = normalized.replace(/^\+?86/, '');
      if (digits.length >= 7) return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
    }
    if (type === 'idCard' && normalized.length >= 10) {
      return `${normalized.slice(0, 6)}********${normalized.slice(-4)}`;
    }
    if (type === 'bankCard' && normalized.length >= 8) {
      return `${normalized.slice(0, 4)} **** **** ${normalized.slice(-4)}`;
    }
    return type ? maskGeneric(raw) : raw;
  }

  function numericValue(value) {
    const raw = text(value).replace(/,/g, '');
    if (!raw || !/^-?(?:\d+\.?\d*|\.\d+)$/.test(raw)) return null;
    const number = Number(raw);
    return Number.isFinite(number) ? number : null;
  }

  function quantile(sorted, ratio) {
    const position = (sorted.length - 1) * ratio;
    const lower = Math.floor(position);
    const remainder = position - lower;
    return sorted[lower + 1] === undefined
      ? sorted[lower]
      : sorted[lower] + remainder * (sorted[lower + 1] - sorted[lower]);
  }

  function outlierCount(values) {
    if (values.length < 4) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const q1 = quantile(sorted, 0.25);
    const q3 = quantile(sorted, 0.75);
    const iqr = q3 - q1;
    const lower = q1 - 1.5 * iqr;
    const upper = q3 + 1.5 * iqr;
    return values.filter((value) => value < lower || value > upper).length;
  }

  function analyze(rows, suppliedColumns) {
    const safeRows = Array.isArray(rows) ? rows : [];
    const columns = Array.isArray(suppliedColumns) && suppliedColumns.length
      ? suppliedColumns.map(text)
      : [...new Set(safeRows.flatMap((row) => Object.keys(row || {})))];
    const findings = [];
    const profiles = [];
    let missingCells = 0;
    let outlierCells = 0;

    columns.forEach((column) => {
      const values = safeRows.map((row) => text(row ? row[column] : ''));
      const nonEmpty = values.filter(Boolean);
      const missing = values.length - nonEmpty.length;
      const matches = { idCard: 0, bankCard: 0, phone: 0, email: 0 };
      nonEmpty.forEach((value) => {
        const type = detectSensitiveType(value);
        if (type) matches[type] += 1;
      });

      const sensitiveType = Object.keys(matches).reduce((best, type) => {
        if (!best || matches[type] > matches[best]) return type;
        return best;
      }, null);
      const resolvedSensitiveType = sensitiveType && matches[sensitiveType] > 0 ? sensitiveType : null;
      const sensitiveCount = resolvedSensitiveType ? matches[resolvedSensitiveType] : 0;
      const numericValues = nonEmpty.map(numericValue).filter((value) => value !== null);
      const dateCount = nonEmpty.filter((value) => /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(value) && !Number.isNaN(Date.parse(value))).length;
      const kind = !nonEmpty.length
        ? 'empty'
        : numericValues.length / nonEmpty.length >= 0.8 && !resolvedSensitiveType
          ? 'numeric'
          : dateCount / nonEmpty.length >= 0.8
            ? 'date'
            : 'text';
      const outliers = kind === 'numeric' ? outlierCount(numericValues) : 0;
      const missingRate = values.length ? missing / values.length : 0;

      missingCells += missing;
      outlierCells += outliers;
      profiles.push({
        name: column,
        kind,
        rows: values.length,
        nonEmpty: nonEmpty.length,
        missing,
        missingRate,
        uniqueCount: new Set(nonEmpty).size,
        sensitiveType: resolvedSensitiveType,
        sensitiveCount,
        sensitiveMatches: matches,
        outliers
      });

      if (resolvedSensitiveType) {
        const definition = TYPE_DEFINITIONS[resolvedSensitiveType];
        findings.push({
          category: 'sensitive',
          severity: definition.severity,
          column,
          count: sensitiveCount,
          title: `${column}：发现${definition.label}`,
          detail: `识别到 ${sensitiveCount} 条${definition.label}，占该字段非空数据的 ${Math.round((sensitiveCount / nonEmpty.length) * 100)}%。`,
          recommendation: definition.recommendation
        });
      }

      if (missing > 0) {
        findings.push({
          category: 'quality',
          severity: missingRate >= 0.2 ? 'medium' : 'low',
          column,
          count: missing,
          title: `${column}：存在缺失值`,
          detail: `${missing} 条记录为空，缺失率 ${(missingRate * 100).toFixed(1)}%。`,
          recommendation: missingRate >= 0.2
            ? '确认该字段是否必填，并回溯数据采集或系统同步环节。'
            : '补充缺失信息，或在分析时明确空值处理口径。'
        });
      }

      const hintedType = headerType(column);
      if (resolvedSensitiveType && hintedType === resolvedSensitiveType && sensitiveCount < nonEmpty.length) {
        findings.push({
          category: 'quality',
          severity: 'medium',
          column,
          count: nonEmpty.length - sensitiveCount,
          title: `${column}：部分格式不一致`,
          detail: `${nonEmpty.length - sensitiveCount} 条非空数据未通过${TYPE_DEFINITIONS[resolvedSensitiveType].label}格式校验。`,
          recommendation: '检查手工录入、复制格式及历史数据，统一字段校验规则。'
        });
      }

      if (outliers > 0) {
        findings.push({
          category: 'quality',
          severity: 'low',
          column,
          count: outliers,
          title: `${column}：存在数值离群点`,
          detail: `按四分位距规则识别到 ${outliers} 个离群值，可能反映真实业务，也可能是录入异常。`,
          recommendation: '结合业务口径复核极大值、极小值和单位，不建议直接删除。'
        });
      }
    });

    const seenRows = new Set();
    let duplicateRows = 0;
    safeRows.forEach((row) => {
      const fingerprint = JSON.stringify(columns.map((column) => text(row ? row[column] : '')));
      if (seenRows.has(fingerprint)) duplicateRows += 1;
      seenRows.add(fingerprint);
    });

    if (duplicateRows > 0) {
      const duplicateRate = safeRows.length ? duplicateRows / safeRows.length : 0;
      findings.push({
        category: 'quality',
        severity: duplicateRate >= 0.05 ? 'medium' : 'low',
        column: null,
        count: duplicateRows,
        title: '发现完全重复的数据行',
        detail: `${duplicateRows} 行与前面的记录完全重复，重复率 ${(duplicateRate * 100).toFixed(1)}%。`,
        recommendation: '确认是否为重复导入或重复采集；去重前保留原始文件和处理记录。'
      });
    }

    findings.sort((a, b) => {
      const weight = { high: 0, medium: 1, low: 2 };
      return weight[a.severity] - weight[b.severity];
    });
    findings.forEach((finding, index) => {
      finding.id = `finding-${index + 1}`;
    });

    const sensitiveColumns = profiles.filter((profile) => profile.sensitiveType);
    const sensitiveCells = sensitiveColumns.reduce((total, profile) => total + profile.sensitiveCount, 0);
    const highRiskColumns = sensitiveColumns.filter((profile) => TYPE_DEFINITIONS[profile.sensitiveType].severity === 'high').length;
    const cellCount = safeRows.length * columns.length;
    const missingRatio = cellCount ? missingCells / cellCount : 0;
    const duplicateRatio = safeRows.length ? duplicateRows / safeRows.length : 0;
    const outlierRatio = safeRows.length ? outlierCells / safeRows.length : 0;
    let penalty = sensitiveColumns.reduce((total, profile) => {
      return total + (TYPE_DEFINITIONS[profile.sensitiveType].severity === 'high' ? 12 : 6);
    }, 0);
    penalty += Math.min(15, missingRatio * 50);
    penalty += Math.min(15, duplicateRatio * 100);
    penalty += Math.min(5, outlierRatio * 100);
    const score = Math.max(0, Math.round(100 - penalty));

    return {
      columns,
      rowCount: safeRows.length,
      profiles,
      findings,
      sensitiveDistribution: Object.entries(TYPE_DEFINITIONS).map(([type, definition]) => ({
        type,
        label: definition.label,
        severity: definition.severity,
        columns: profiles.filter((profile) => profile.sensitiveType === type).length,
        count: profiles.reduce((total, profile) => total + (profile.sensitiveType === type ? profile.sensitiveCount : 0), 0)
      })).filter((item) => item.count > 0),
      summary: {
        score,
        riskLevel: score >= 85 ? 'low' : score >= 70 ? 'medium' : 'high',
        totalRows: safeRows.length,
        totalColumns: columns.length,
        sensitiveColumns: sensitiveColumns.length,
        sensitiveCells,
        highRiskColumns,
        missingCells,
        duplicateRows,
        outlierCells,
        qualityIssues: findings.filter((finding) => finding.category === 'quality').length
      },
      labels: {
        types: Object.fromEntries(Object.entries(TYPE_DEFINITIONS).map(([key, value]) => [key, value.label])),
        severities: { ...SEVERITY_LABELS }
      }
    };
  }

  return {
    analyze,
    detectSensitiveType,
    maskValue,
    headerType,
    isValidIdCard,
    isValidBankCard,
    TYPE_DEFINITIONS,
    SEVERITY_LABELS
  };
});
