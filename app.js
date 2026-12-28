(function () {
  'use strict';

  const MAX_FILE_SIZE = 30 * 1024 * 1024;
  const PAGE_SIZE = 8;
  const engine = window.ComplianceEngine;
  const state = {
    rows: [],
    columns: [],
    result: null,
    fileName: '',
    fileSize: 0,
    isSample: false,
    masked: true,
    filter: 'all',
    page: 0,
    inspectedAt: null
  };

  const byId = (id) => document.getElementById(id);
  const fileInput = byId('file-input');
  let toastTimer;

  function makeElement(tag, className, content) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (content !== undefined) element.textContent = content;
    return element;
  }

  function text(value) {
    return value === null || value === undefined ? '' : String(value).trim();
  }

  function showToast(message, isError) {
    const toast = byId('toast');
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle('error', Boolean(isError));
    toast.classList.add('show');
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 4200);
  }

  function setLoading(visible) {
    byId('loading').hidden = !visible;
  }

  function formatBytes(bytes) {
    if (!bytes) return '内置演示数据';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatDateTime(date) {
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
    }).format(date);
  }

  function normalizeHeaders(matrix) {
    const width = Math.max(...matrix.map((row) => row.length), 0);
    const seen = new Map();
    return Array.from({ length: width }, (_, index) => {
      const base = text(matrix[0][index]) || `未命名字段_${index + 1}`;
      const count = (seen.get(base) || 0) + 1;
      seen.set(base, count);
      return count === 1 ? base : `${base}_${count}`;
    });
  }

  function matrixToRows(matrix) {
    if (!matrix.length) throw new Error('工作表为空，请选择包含表头和数据的文件。');
    const columns = normalizeHeaders(matrix);
    if (!columns.length) throw new Error('未识别到字段，请检查首行表头。');
    const rows = matrix.slice(1).filter((row) => row.some((cell) => text(cell))).map((row) => {
      const record = {};
      columns.forEach((column, index) => {
        record[column] = row[index] === undefined || row[index] === null ? '' : String(row[index]);
      });
      return record;
    });
    if (!rows.length) throw new Error('文件中只有表头，没有可检查的数据行。');
    return { rows, columns };
  }

  async function handleFile(file) {
    if (!file) return;
    const extension = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : '';
    if (!['csv', 'xlsx', 'xls'].includes(extension)) {
      showToast('请选择 CSV、XLSX 或 XLS 格式的文件。', true);
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      showToast('文件超过 30 MB，请拆分后再进行本地检查。', true);
      return;
    }
    if (!window.XLSX) {
      showToast('本地表格解析组件缺失，请确认 vendor 文件夹与页面放在一起。', true);
      return;
    }

    setLoading(true);
    await new Promise((resolve) => window.setTimeout(resolve, 40));
    try {
      const buffer = await file.arrayBuffer();
      const workbook = window.XLSX.read(buffer, { type: 'array', cellDates: false });
      if (!workbook.SheetNames.length) throw new Error('文件中没有可读取的工作表。');
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const matrix = window.XLSX.utils.sheet_to_json(firstSheet, {
        header: 1, defval: '', raw: false, blankrows: false
      });
      const { rows, columns } = matrixToRows(matrix);
      loadData(rows, columns, file.name, file.size, false);
      showToast(`已在本地完成 ${rows.length.toLocaleString('zh-CN')} 行数据检查。`);
    } catch (error) {
      const message = error && error.message ? error.message : '文件解析失败。';
      showToast(`无法检查该文件：${message}`, true);
    } finally {
      setLoading(false);
      fileInput.value = '';
    }
  }

  function loadData(rows, columns, fileName, fileSize, isSample) {
    state.rows = rows;
    state.columns = columns;
    state.fileName = fileName;
    state.fileSize = fileSize;
    state.isSample = isSample;
    state.result = engine.analyze(rows, columns);
    state.masked = true;
    state.filter = 'all';
    state.page = 0;
    state.inspectedAt = new Date();

    byId('welcome').hidden = true;
    byId('dashboard').hidden = false;
    byId('mask-toggle').checked = true;
    document.querySelectorAll('.filter-button').forEach((button) => {
      button.classList.toggle('active', button.dataset.filter === 'all');
    });
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderAll() {
    renderSummary();
    renderSensitiveChart();
    renderFindings();
    renderPreview();
  }

  function renderSummary() {
    const { summary } = state.result;
    byId('source-name').textContent = state.fileName;
    byId('source-meta').textContent = `${formatBytes(state.fileSize)} · ${summary.totalRows.toLocaleString('zh-CN')} 行 × ${summary.totalColumns} 列`;
    byId('result-subtitle').textContent = `检查时间 ${formatDateTime(state.inspectedAt)} · 内置规则集 1.0 · 未使用云端服务`;
    byId('score-value').textContent = summary.score;
    byId('score-ring').style.setProperty('--score', summary.score);
    byId('rows-value').textContent = summary.totalRows.toLocaleString('zh-CN');
    byId('columns-value').textContent = `${summary.totalColumns} 个字段 · ${summary.sensitiveCells.toLocaleString('zh-CN')} 条敏感数据`;
    byId('sensitive-value').textContent = summary.sensitiveColumns;
    byId('high-risk-value').textContent = `${summary.highRiskColumns} 个高敏感字段，建议优先治理`;
    byId('quality-value').textContent = summary.qualityIssues;
    byId('missing-value').textContent = `${summary.missingCells} 个缺失单元格 · ${summary.duplicateRows} 行重复`;
    byId('quality-missing').textContent = summary.missingCells.toLocaleString('zh-CN');
    byId('quality-duplicates').textContent = summary.duplicateRows.toLocaleString('zh-CN');
    byId('quality-outliers').textContent = summary.outlierCells.toLocaleString('zh-CN');

    const badge = byId('risk-badge');
    badge.className = `risk-badge ${summary.riskLevel}`;
    badge.textContent = summary.riskLevel === 'high' ? '整体风险较高' : summary.riskLevel === 'medium' ? '建议关注风险' : '整体状态良好';
  }

  function renderSensitiveChart() {
    const container = byId('sensitive-chart');
    container.replaceChildren();
    const distribution = state.result.sensitiveDistribution;
    if (!distribution.length) {
      container.appendChild(makeElement('div', 'empty-chart', '当前规则未识别到敏感信息\n仍建议结合业务语义进行人工复核。'));
      return;
    }
    const maximum = Math.max(...distribution.map((item) => item.count), 1);
    distribution.forEach((item) => {
      const row = makeElement('div', 'bar-row');
      row.appendChild(makeElement('span', 'bar-label', item.label));
      const track = makeElement('div', 'bar-track');
      const fill = makeElement('div', `bar-fill ${item.severity}`);
      fill.style.width = `${Math.max(3, (item.count / maximum) * 100)}%`;
      fill.title = `${item.columns} 个字段`;
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(makeElement('span', 'bar-value', `${item.count} 条`));
      container.appendChild(row);
    });
  }

  function renderFindings() {
    const container = byId('findings-list');
    container.replaceChildren();
    const findings = state.result.findings.filter((finding) => state.filter === 'all' || finding.severity === state.filter);
    if (!findings.length) {
      const message = state.result.findings.length ? '该风险等级下暂无发现。' : '当前规则未发现问题，建议结合业务要求人工复核。';
      container.appendChild(makeElement('div', 'empty-findings', message));
      return;
    }

    findings.forEach((finding) => {
      const article = makeElement('article', 'finding');
      article.appendChild(makeElement('span', `severity-tag ${finding.severity}`, engine.SEVERITY_LABELS[finding.severity]));
      const main = makeElement('div', 'finding-main');
      main.appendChild(makeElement('h4', '', finding.title));
      main.appendChild(makeElement('p', '', finding.detail));
      article.appendChild(main);
      const recommendation = makeElement('div', 'finding-recommendation');
      recommendation.appendChild(makeElement('strong', '', '治理建议'));
      recommendation.appendChild(makeElement('p', '', finding.recommendation));
      article.appendChild(recommendation);
      container.appendChild(article);
    });
  }

  function renderPreview() {
    const head = byId('preview-head');
    const body = byId('preview-body');
    head.replaceChildren();
    body.replaceChildren();
    const profileMap = new Map(state.result.profiles.map((profile) => [profile.name, profile]));
    const headerRow = document.createElement('tr');
    state.columns.forEach((column) => {
      const profile = profileMap.get(column);
      const th = makeElement('th', profile && profile.sensitiveType ? 'sensitive-heading' : '', column);
      if (profile && profile.sensitiveType) th.title = `敏感字段：${state.result.labels.types[profile.sensitiveType]}`;
      headerRow.appendChild(th);
    });
    head.appendChild(headerRow);

    const start = state.page * PAGE_SIZE;
    const pageRows = state.rows.slice(start, start + PAGE_SIZE);
    pageRows.forEach((row) => {
      const tr = document.createElement('tr');
      state.columns.forEach((column) => {
        const raw = text(row[column]);
        const profile = profileMap.get(column);
        const display = state.masked ? engine.maskValue(raw, column) : raw;
        const td = makeElement('td', profile && profile.sensitiveType ? 'cell-sensitive' : '', display || '—');
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });

    const end = Math.min(start + PAGE_SIZE, state.rows.length);
    byId('page-info').textContent = `第 ${start + 1}–${end} 行，共 ${state.rows.length.toLocaleString('zh-CN')} 行`;
    byId('preview-note').textContent = state.masked ? '敏感字段已默认脱敏，仅用于快速核对。' : '原始值仅在当前页面显示，请勿在共享屏幕时关闭脱敏。';
    byId('prev-page').disabled = state.page === 0;
    byId('next-page').disabled = end >= state.rows.length;
  }

  function baseFileName() {
    const cleaned = state.fileName.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_').trim();
    return cleaned || '数据文件';
  }

  function downloadBlob(content, type, fileName) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function csvCell(value) {
    let raw = text(value);
    if (/^\s*[=+\-@]/.test(raw)) raw = `'${raw}`;
    return `"${raw.replace(/"/g, '""')}"`;
  }

  function exportMaskedCsv() {
    const lines = [state.columns.map(csvCell).join(',')];
    state.rows.forEach((row) => {
      lines.push(state.columns.map((column) => csvCell(engine.maskValue(row[column], column))).join(','));
    });
    downloadBlob(`\ufeff${lines.join('\r\n')}`, 'text/csv;charset=utf-8', `${baseFileName()}_脱敏数据.csv`);
    showToast('脱敏 CSV 已在本地生成。');
  }

  function escapeHtml(value) {
    return text(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function buildReport() {
    const result = state.result;
    const summary = result.summary;
    const kindLabels = { numeric: '数值', date: '日期', text: '文本', empty: '空字段' };
    const riskText = summary.riskLevel === 'high' ? '整体风险较高' : summary.riskLevel === 'medium' ? '建议关注风险' : '整体状态良好';
    const findingHtml = result.findings.length ? result.findings.map((finding) => `
      <article class="finding ${finding.severity}">
        <div><span class="tag">${escapeHtml(engine.SEVERITY_LABELS[finding.severity])}</span><h3>${escapeHtml(finding.title)}</h3><p>${escapeHtml(finding.detail)}</p></div>
        <p class="recommendation"><strong>治理建议</strong>${escapeHtml(finding.recommendation)}</p>
      </article>`).join('') : '<p class="empty">当前规则未发现问题，建议结合业务要求人工复核。</p>';
    const profileRows = result.profiles.map((profile) => `<tr>
      <td>${escapeHtml(profile.name)}</td><td>${kindLabels[profile.kind]}</td><td>${profile.nonEmpty}</td><td>${profile.missing}</td>
      <td>${profile.sensitiveType ? escapeHtml(result.labels.types[profile.sensitiveType]) : '—'}</td><td>${profile.sensitiveCount}</td><td>${profile.outliers}</td>
    </tr>`).join('');

    return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escapeHtml(baseFileName())} · 数据合规检查报告</title>
<style>
:root{--ink:#172927;--muted:#667673;--primary:#126b5d;--line:#dfe6e1;--paper:#f4f6f2}*{box-sizing:border-box}body{margin:0;color:var(--ink);background:var(--paper);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;line-height:1.65}main{max-width:1080px;margin:38px auto;padding:0 24px}header{padding:32px;color:white;background:#173f39;border-radius:18px}header small{color:#b5cbc3;letter-spacing:.12em}h1{margin:12px 0 8px;font-size:28px}header p{margin:0;color:#c6d7d1;font-size:12px}.notice{padding:14px 18px;margin:18px 0;color:#426159;background:#e4eee9;border-radius:10px;font-size:12px}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.metric{padding:20px;background:white;border:1px solid var(--line);border-radius:12px}.metric span{display:block;color:var(--muted);font-size:11px}.metric strong{display:block;margin-top:8px;font-size:28px}.metric small{color:var(--muted);font-size:10px}section{padding:24px;margin-top:16px;background:white;border:1px solid var(--line);border-radius:14px}h2{margin:0 0 18px;font-size:18px}.finding{display:grid;grid-template-columns:1.3fr 1fr;gap:24px;padding:18px 0;border-top:1px solid var(--line)}.finding h3{margin:8px 0 5px;font-size:13px}.finding p{margin:0;color:var(--muted);font-size:11px}.tag{padding:4px 8px;border-radius:5px;font-size:10px}.high .tag{color:#a73e38;background:#faece9}.medium .tag{color:#936013;background:#fbf1dc}.low .tag{color:#477285;background:#eaf2f5}.recommendation{padding-left:16px;border-left:2px solid #e2f0eb}.recommendation strong{display:block;margin-bottom:5px;color:var(--primary);font-size:10px}.table-wrap{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:11px;white-space:nowrap}th,td{padding:10px;text-align:left;border-bottom:1px solid var(--line)}th{color:var(--muted);background:#f5f7f4}footer{padding:20px 4px;color:var(--muted);font-size:10px}.empty{color:var(--muted);font-size:12px}@media(max-width:700px){.metrics{grid-template-columns:repeat(2,1fr)}.finding{grid-template-columns:1fr}}@media print{body{background:white}main{margin:0;max-width:none}section{break-inside:avoid}.finding{break-inside:avoid}}
</style></head><body><main>
<header><small>LOCAL DATA COMPLIANCE REPORT</small><h1>企业数据安全与合规检查报告</h1><p>数据源：${escapeHtml(state.fileName)}　·　检查时间：${escapeHtml(formatDateTime(state.inspectedAt))}　·　规则集：1.0</p></header>
<div class="notice">本报告完全在本地生成，仅包含统计汇总、字段画像与风险明细，不包含原始数据行。评分用于数据治理参考，不构成法律意见或合规认证。</div>
<div class="metrics"><div class="metric"><span>风险治理评分</span><strong>${summary.score}</strong><small>${riskText}</small></div><div class="metric"><span>数据规模</span><strong>${summary.totalRows}</strong><small>${summary.totalColumns} 个字段</small></div><div class="metric"><span>敏感字段</span><strong>${summary.sensitiveColumns}</strong><small>${summary.highRiskColumns} 个高敏感字段</small></div><div class="metric"><span>质量问题</span><strong>${summary.qualityIssues}</strong><small>${summary.missingCells} 个缺失 · ${summary.duplicateRows} 行重复</small></div></div>
<section><h2>风险明细与治理建议</h2>${findingHtml}</section>
<section><h2>字段画像</h2><div class="table-wrap"><table><thead><tr><th>字段</th><th>类型</th><th>非空</th><th>缺失</th><th>敏感类型</th><th>识别条数</th><th>离群点</th></tr></thead><tbody>${profileRows}</tbody></table></div></section>
<footer>数安镜 · 企业数据安全与合规工具　|　所有计算均在当前设备完成，未使用云端模型或外部数据接口。</footer>
</main></body></html>`;
  }

  function exportReport() {
    const date = state.inspectedAt.toISOString().slice(0, 10);
    downloadBlob(buildReport(), 'text/html;charset=utf-8', `${baseFileName()}_合规报告_${date}.html`);
    showToast('合规报告已在本地生成，不包含原始数据行。');
  }

  function resetTool() {
    state.rows = [];
    state.columns = [];
    state.result = null;
    state.page = 0;
    byId('dashboard').hidden = true;
    byId('welcome').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function withIdChecksum(first17) {
    const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    const codes = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
    const sum = weights.reduce((total, weight, index) => total + Number(first17[index]) * weight, 0);
    return first17 + codes[sum % 11];
  }

  function withBankChecksum(first15) {
    let sum = 0;
    for (let index = 0; index < first15.length; index += 1) {
      let digit = Number(first15[first15.length - 1 - index]);
      if (index % 2 === 0) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }
      sum += digit;
    }
    return first15 + String((10 - (sum % 10)) % 10);
  }

  function createSampleRows() {
    const departments = ['研发中心', '市场部', '财务部', '人力资源部', '客户成功部'];
    const rows = Array.from({ length: 13 }, (_, index) => {
      const sequence = String(index + 1).padStart(3, '0');
      return {
        员工编号: `DEMO-${sequence}`,
        姓名: `演示员工${String(index + 1).padStart(2, '0')}`,
        手机号: `1380000${String(index + 1).padStart(4, '0')}`,
        身份证号: withIdChecksum(`11010119900101${String(index + 1).padStart(3, '0')}`),
        工作邮箱: `employee${index + 1}@example.com`,
        银行卡号: withBankChecksum(`62220200000${String(index + 1).padStart(4, '0')}`),
        部门: departments[index % departments.length],
        入职日期: `202${index % 4}-${String((index % 12) + 1).padStart(2, '0')}-15`,
        月薪: String(12000 + (index % 6) * 2300),
        数据用途: '内部培训演示'
      };
    });
    rows[2].工作邮箱 = '';
    rows[4].部门 = '';
    rows[5].手机号 = '13800123';
    rows[9].月薪 = '280000';
    rows.push({ ...rows[0] });
    return rows;
  }

  function loadSample() {
    const rows = createSampleRows();
    loadData(rows, Object.keys(rows[0]), '企业数据_虚构演示样本.csv', 0, true);
    showToast('已加载完全虚构的演示数据，可体验检查与导出流程。');
  }

  byId('select-file').addEventListener('click', () => fileInput.click());
  byId('load-sample').addEventListener('click', loadSample);
  byId('new-file').addEventListener('click', resetTool);
  byId('export-report').addEventListener('click', exportReport);
  byId('export-data').addEventListener('click', exportMaskedCsv);
  fileInput.addEventListener('change', () => handleFile(fileInput.files[0]));

  const dropZone = byId('drop-zone');
  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.click();
    }
  });
  ['dragenter', 'dragover'].forEach((eventName) => dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add('dragging');
  }));
  ['dragleave', 'drop'].forEach((eventName) => dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove('dragging');
  }));
  dropZone.addEventListener('drop', (event) => handleFile(event.dataTransfer.files[0]));

  document.querySelectorAll('.filter-button').forEach((button) => {
    button.addEventListener('click', () => {
      state.filter = button.dataset.filter;
      document.querySelectorAll('.filter-button').forEach((item) => item.classList.toggle('active', item === button));
      renderFindings();
    });
  });

  byId('mask-toggle').addEventListener('change', (event) => {
    state.masked = event.target.checked;
    renderPreview();
  });
  byId('prev-page').addEventListener('click', () => {
    if (state.page > 0) {
      state.page -= 1;
      renderPreview();
    }
  });
  byId('next-page').addEventListener('click', () => {
    if ((state.page + 1) * PAGE_SIZE < state.rows.length) {
      state.page += 1;
      renderPreview();
    }
  });
})();
