TK.tool('csv-transpose', {
  inputs: [
    { id: 'in', label: ['CSV · TSV 텍스트', 'CSV / TSV text'], rows: 10, sample: '월,서울,부산,대구\n1월,120,80,45\n2월,135,92,50\n3월,150,110,61\n"4월 (예상, 잠정)",160,118,"72"', show: function (o) { return o.mode !== 'file'; } },
    { id: 'file', type: 'file', label: ['CSV · TSV · TXT 파일 선택 (서버로 전송되지 않습니다)', 'Choose a CSV / TSV / TXT file (never uploaded)'], show: function (o) { return o.mode === 'file'; } }
  ],
  options: [
    { id: 'mode', type: 'select', label: ['입력 방식', 'Input'], choices: [['text', ['텍스트 붙여 넣기', 'Paste text']], ['file', ['파일 선택', 'Choose a file']]], default: 'text' },
    { id: 'op', type: 'select', label: ['변환', 'Operation'], choices: [['transpose', ['행·열 바꾸기 (전치)', 'Transpose rows and columns']], ['cw', ['시계 방향 90° 회전', 'Rotate 90° clockwise']], ['ccw', ['반시계 방향 90° 회전', 'Rotate 90° counter-clockwise']], ['flipv', ['위아래 뒤집기 (행 순서 반대로)', 'Flip vertically (reverse rows)']], ['fliph', ['좌우 뒤집기 (열 순서 반대로)', 'Flip horizontally (reverse columns)']]], default: 'transpose' },
    { id: 'delim', type: 'select', label: ['입력 구분자', 'Input delimiter'], choices: [['auto', ['자동 감지', 'Auto-detect']], [',', ['쉼표 ,', 'Comma ,']], ['\t', ['탭', 'Tab']], [';', ['세미콜론 ;', 'Semicolon ;']], ['|', ['파이프 |', 'Pipe |']]], default: 'auto' },
    { id: 'fmt', type: 'select', label: ['출력 형식', 'Output format'], choices: [['same', ['입력과 같은 구분자 CSV', 'CSV with the input delimiter']], ['csv', ['CSV (쉼표)', 'CSV (comma)']], ['tsv', ['TSV (탭)', 'TSV (tab)']], ['md', ['마크다운 표', 'Markdown table']], ['json', ['JSON (첫 줄을 키로)', 'JSON (first row as keys)']]], default: 'same' },
    { id: 'trim', type: 'checkbox', label: ['각 셀 앞뒤 공백 제거', 'Trim cell whitespace'], default: false },
    { id: 'skip', type: 'checkbox', label: ['완전히 빈 줄 건너뛰기', 'Skip completely empty lines'], default: true }
  ],
  outputs: [{ id: 'info', label: ['요약', 'Summary'], kind: 'kv' }, { id: 'table', label: ['미리보기 (처음 100행)', 'Preview (first 100 rows)'], kind: 'table' }, { id: 'out', label: ['결과', 'Result'], kind: 'code', ext: 'csv' }, { id: 'issues', label: ['참고', 'Notes'], kind: 'list' }],
  run: function (v, o, t) {
    var text;
    if (o.mode === 'file') { var f = v.file; if (!f || f.text == null) throw new Error(t('파일을 선택하세요', 'Choose a file')); text = f.text; } else text = String(v['in'] == null ? '' : v['in']);
    if (!text.trim()) throw new Error(t('데이터를 입력하세요', 'Enter some data'));
    var notes = [], hadBom = text.charCodeAt(0) === 0xFEFF; if (hadBom) text = text.slice(1);
    var delim = o.delim;
    if (delim === 'auto') {
      var best = ',', bestScore = -1, sample = text.split(/\r?\n/).slice(0, 10);
      [',', '\t', ';', '|'].forEach(function (d) {
        var counts = sample.filter(Boolean).map(function (line) { var q = false, c = 0; for (var i = 0; i < line.length; i++) { if (line[i] === '"') q = !q; else if (line[i] === d && !q) c++; } return c; });
        if (!counts.length || !counts[0]) return;
        var consistent = counts.filter(function (c) { return c === counts[0]; }).length / counts.length, score = consistent * 10 + Math.min(counts[0], 9) * 0.1;
        if (score > bestScore) { bestScore = score; best = d; }
      });
      delim = best;
    }
    var rows = [], row = [], cell = '', q = false, i = 0, n = text.length, hadQuoteNewline = false;
    while (i < n) {
      var c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; } if (c === '\n' || c === '\r') hadQuoteNewline = true; cell += c; i++; continue; }
      if (c === '"' && cell === '') { q = true; i++; continue; }
      if (c === delim) { row.push(cell); cell = ''; i++; continue; }
      if (c === '\r' || c === '\n') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
      cell += c; i++;
    }
    if (q) notes.push('⚠️ ' + t('따옴표가 닫히지 않았습니다. 마지막 셀이 의도와 다를 수 있습니다', 'A quote is not closed; the last cell may not be what you intended'));
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    if (o.trim) rows = rows.map(function (r) { return r.map(function (x) { return x.trim(); }); });
    var before = rows.length;
    if (o.skip) rows = rows.filter(function (r) { return !(r.length === 1 && r[0] === '') && !r.every(function (x) { return x === ''; }); });
    if (rows.length < before) notes.push('ℹ️ ' + t('빈 줄 ' + (before - rows.length) + '개를 건너뛰었습니다', 'Skipped ' + (before - rows.length) + ' empty line(s)'));
    if (!rows.length) throw new Error(t('데이터가 비어 있습니다', 'The data is empty'));
    var width = 0; rows.forEach(function (r) { width = Math.max(width, r.length); });
    var ragged = rows.filter(function (r) { return r.length !== width; }).length;
    if (ragged) notes.push('⚠️ ' + t('열 개수가 다른 줄이 ' + ragged + '개 있어 빈 셀로 채웠습니다 (가장 긴 줄은 ' + width + '열)', ragged + ' line(s) have a different number of columns and were padded with empty cells (the longest has ' + width + ')'));
    var grid = rows.map(function (r) { var x = r.slice(); while (x.length < width) x.push(''); return x; });
    var H = grid.length, W = width, out2;
    if (o.op === 'transpose') { out2 = []; for (var cI = 0; cI < W; cI++) { var nr = []; for (var rI = 0; rI < H; rI++) nr.push(grid[rI][cI]); out2.push(nr); } }
    else if (o.op === 'cw') { out2 = []; for (var c2 = 0; c2 < W; c2++) { var nr2 = []; for (var r2 = H - 1; r2 >= 0; r2--) nr2.push(grid[r2][c2]); out2.push(nr2); } }
    else if (o.op === 'ccw') { out2 = []; for (var c3 = W - 1; c3 >= 0; c3--) { var nr3 = []; for (var r3 = 0; r3 < H; r3++) nr3.push(grid[r3][c3]); out2.push(nr3); } }
    else if (o.op === 'flipv') out2 = grid.slice().reverse();
    else out2 = grid.map(function (r) { return r.slice().reverse(); });
    var outDelim = o.fmt === 'tsv' ? '\t' : o.fmt === 'csv' ? ',' : delim;
    function esc(x, d) { return /["\r\n]/.test(x) || x.indexOf(d) >= 0 ? '"' + x.replace(/"/g, '""') + '"' : x; }
    var result;
    if (o.fmt === 'md') {
      var head = out2[0], body = out2.slice(1);
      var mdc = function (x) { return String(x).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>'); };
      result = '| ' + head.map(mdc).join(' | ') + ' |\n| ' + head.map(function () { return '---'; }).join(' | ') + ' |' + body.map(function (r) { return '\n| ' + r.map(mdc).join(' | ') + ' |'; }).join('');
    } else if (o.fmt === 'json') {
      var keys = out2[0].map(function (k, ix) { return k || 'col' + (ix + 1); }), seen = {};
      keys = keys.map(function (k) { var base = k, nI = 2; while (seen[k]) k = base + '_' + nI++; seen[k] = 1; return k; });
      result = JSON.stringify(out2.slice(1).map(function (r) { var ob = {}; keys.forEach(function (k, ix) { ob[k] = r[ix]; }); return ob; }), null, 2);
    } else result = out2.map(function (r) { return r.map(function (x) { return esc(x, outDelim); }).join(outDelim); }).join('\n');
    if (hadQuoteNewline) notes.push('ℹ️ ' + t('따옴표 안의 줄바꿈이 있는 셀이 있습니다. 결과에서도 따옴표로 감싸 유지합니다', 'Some cells contain line breaks inside quotes; they stay quoted in the result'));
    if (hadBom) notes.push('ℹ️ ' + t('파일 앞의 BOM 을 제거했습니다', 'Removed the BOM at the start of the file'));
    var DN = { ',': t('쉼표', 'comma'), '\t': t('탭', 'tab'), ';': t('세미콜론', 'semicolon'), '|': t('파이프', 'pipe') };
    if (o.fmt === 'json') notes.push('ℹ️ ' + t('JSON 은 변환 결과의 첫 줄을 키로 사용합니다. 값은 모두 문자열입니다', 'JSON uses the first line of the result as keys; every value is a string'));
    if (o.mode === 'file') notes.push('ℹ️ ' + t('한글이 깨져 보이면 파일이 EUC-KR(CP949)일 수 있습니다. "인코딩 변환" 도구로 UTF-8 로 바꾼 뒤 사용하세요', 'If Korean looks garbled the file may be EUC-KR (CP949); convert it to UTF-8 with the Encoding Converter first'));
    return { _status: t('✅ ' + H + '행 × ' + W + '열 → ' + out2.length + '행 × ' + (out2[0] ? out2[0].length : 0) + '열', '✅ ' + H + ' × ' + W + ' → ' + out2.length + ' × ' + (out2[0] ? out2[0].length : 0)), info: [[['입력', 'Input'], H + ' × ' + W + ' (' + t('행 × 열', 'rows × columns') + ')'], [['출력', 'Output'], out2.length + ' × ' + (out2[0] ? out2[0].length : 0)], [['감지한 구분자', 'Delimiter'], DN[delim] || JSON.stringify(delim)], [['셀 수', 'Cells'], String(H * W)]], table: { head: (out2[0] || []).map(function (_, ix) { return ['열 ' + (ix + 1), 'Col ' + (ix + 1)]; }), rows: out2.slice(0, 100), empty: ['데이터가 없습니다', 'No data'] }, out: result, issues: notes };
  }
});
