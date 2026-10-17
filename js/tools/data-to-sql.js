TK.tool('data-to-sql', {
  inputs: [
    { id: 'in', label: ['CSV · TSV · JSON 배열 · NDJSON', 'CSV / TSV / JSON array / NDJSON'], rows: 10, sample: 'id,name,email,joined,score,active,zip\n1,Kim Minsu,minsu@example.com,2026-01-05,87.5,true,04524\n2,"O\'Neil, Ann",ann@example.com,2026-02-11 09:30:00,92,false,10001\n3,박지연,,2026-03-20,,true,06236', show: function (o) { return o.mode !== 'file'; } },
    { id: 'file', type: 'file', label: ['CSV · TSV · JSON 파일 선택 (서버로 전송되지 않습니다)', 'Choose a CSV / TSV / JSON file (never uploaded)'], show: function (o) { return o.mode === 'file'; } }
  ],
  options: [
    { id: 'mode', type: 'select', label: ['입력 방식', 'Input'], choices: [['text', ['텍스트 붙여 넣기', 'Paste text']], ['file', ['파일 선택', 'Choose a file']]], default: 'text' },
    { id: 'db', type: 'select', label: ['데이터베이스', 'Database'], choices: [['mysql', 'MySQL / MariaDB'], ['postgres', 'PostgreSQL'], ['sqlite', 'SQLite'], ['mssql', 'SQL Server'], ['oracle', 'Oracle']], default: 'mysql' },
    { id: 'table', type: 'text', label: ['테이블 이름', 'Table name'], default: 'users' },
    { id: 'create', type: 'checkbox', label: ['CREATE TABLE 포함 (타입 자동 추정)', 'Include CREATE TABLE (types inferred)'], default: true },
    { id: 'stmt', type: 'select', label: ['삽입 방식', 'Insert style'], choices: [['insert', 'INSERT'], ['ignore', ['중복 무시 (INSERT IGNORE / ON CONFLICT DO NOTHING)', 'Ignore duplicates (INSERT IGNORE / ON CONFLICT DO NOTHING)']]], default: 'insert' },
    { id: 'batch', type: 'select', label: ['한 문장에 묶을 행 수', 'Rows per statement'], choices: [['1', ['1행씩', '1 row']], ['50', '50'], ['500', '500'], ['all', ['전체 한 문장 (최대 1000행씩)', 'All in one (max 1000)']]], default: '50' },
    { id: 'snake', type: 'checkbox', label: ['열 이름을 snake_case 로 정리', 'Convert column names to snake_case'], default: true },
    { id: 'nullEmpty', type: 'checkbox', label: ['빈 칸은 NULL 로', 'Empty cells become NULL'], default: true },
    { id: 'hdr', type: 'checkbox', label: ['CSV 첫 줄은 열 이름', 'CSV first line is the header'], default: true }
  ],
  outputs: [{ id: 'out', label: ['SQL', 'SQL'], kind: 'code', ext: 'sql' }, { id: 'schema', label: ['추정한 열 정보', 'Inferred columns'], kind: 'table' }, { id: 'issues', label: ['참고', 'Notes'], kind: 'list' }],
  run: function (v, o, t) {
    var text;
    if (o.mode === 'file') { var f = v.file; if (!f || f.text == null) throw new Error(t('파일을 선택하세요', 'Choose a file')); text = f.text; } else text = String(v['in'] == null ? '' : v['in']);
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    if (!text.trim()) throw new Error(t('데이터를 입력하세요', 'Enter some data'));
    var notes = [], db = o.db, cols = [], data = [], first = text.trim().charAt(0);
    /* ---- 입력 해석 ---- */
    if (first === '[' || first === '{') {
      var arr;
      try { arr = JSON.parse(text); } catch (e) {
        var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); });
        try { arr = lines.map(function (l) { return JSON.parse(l); }); } catch (e2) { throw new Error(t('JSON 구문 오류: ', 'JSON syntax error: ') + e.message); }
      }
      if (!Array.isArray(arr)) arr = [arr];
      if (!arr.length || !arr.every(function (x) { return x && typeof x === 'object' && !Array.isArray(x); })) throw new Error(t('객체의 배열이어야 합니다 (예: [{"id":1}, {"id":2}])', 'Expected an array of objects (e.g. [{"id":1}, {"id":2}])'));
      var seen = {}; arr.forEach(function (ob) { Object.keys(ob).forEach(function (k) { if (!seen[k]) { seen[k] = 1; cols.push(k); } }); });
      data = arr.map(function (ob) { return cols.map(function (k) { var x = ob[k]; return x === undefined ? null : x; }); });
      notes.push('ℹ️ ' + t('JSON 입력: 객체의 키를 열로 사용했습니다 (' + cols.length + '개)', 'JSON input: object keys became columns (' + cols.length + ')'));
      if (arr.some(function (ob) { return cols.some(function (k) { return ob[k] !== null && typeof ob[k] === 'object'; }); })) notes.push('ℹ️ ' + t('중첩된 객체·배열은 JSON 문자열로 저장합니다', 'Nested objects and arrays are stored as JSON strings'));
    } else {
      var delim = ',', cnt = { ',': 0, '\t': 0, ';': 0, '|': 0 }, l0 = text.split(/\r?\n/)[0];
      Object.keys(cnt).forEach(function (d) { cnt[d] = l0.split(d).length - 1; });
      delim = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; })[0]; if (!cnt[delim]) delim = ',';
      var rows = [], row = [], cell = '', q = false, i = 0, n = text.length;
      while (i < n) {
        var c = text[i];
        if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; } cell += c; i++; continue; }
        if (c === '"' && cell === '') { q = true; i++; continue; }
        if (c === delim) { row.push(cell); cell = ''; i++; continue; }
        if (c === '\r' || c === '\n') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
        cell += c; i++;
      }
      if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
      rows = rows.filter(function (r) { return !(r.length === 1 && r[0] === ''); });
      if (!rows.length) throw new Error(t('데이터가 비어 있습니다', 'The data is empty'));
      var width = 0; rows.forEach(function (r) { width = Math.max(width, r.length); });
      if (o.hdr) { cols = rows[0].map(function (h, ix) { return h.trim() || 'column_' + (ix + 1); }); rows = rows.slice(1); } else { for (var k = 0; k < width; k++) cols.push('column_' + (k + 1)); }
      while (cols.length < width) cols.push('column_' + (cols.length + 1));
      data = rows.map(function (r) { var x = []; for (var j = 0; j < cols.length; j++) { var val = r[j]; x.push(val === undefined ? null : (o.nullEmpty && val === '' ? null : val)); } return x; });
      var ragged = rows.filter(function (r) { return r.length !== cols.length; }).length;
      if (ragged) notes.push('⚠️ ' + t('열 개수가 맞지 않는 행 ' + ragged + '개는 모자란 칸을 NULL 로 채웠습니다', ragged + ' row(s) with a different column count were padded with NULL'));
    }
    if (!data.length) throw new Error(t('삽입할 행이 없습니다', 'There are no rows to insert'));
    /* ---- 열 이름 ---- */
    function snake(s) { return String(s).trim().replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'col'; }
    var names = cols.map(function (cn) { return o.snake ? snake(cn) : String(cn); }), used = {};
    names = names.map(function (nm) { var base = nm, nI = 2; while (used[nm.toLowerCase()]) nm = base + '_' + nI++; used[nm.toLowerCase()] = 1; return nm; });
    if (names.some(function (nm, ix) { return nm !== String(cols[ix]); }) && o.snake) notes.push('ℹ️ ' + t('열 이름을 정리했습니다: ' + cols.map(function (c0, ix) { return c0 !== names[ix] ? c0 + ' → ' + names[ix] : null; }).filter(Boolean).slice(0, 5).join(', '), 'Column names were cleaned: ' + cols.map(function (c0, ix) { return c0 !== names[ix] ? c0 + ' → ' + names[ix] : null; }).filter(Boolean).slice(0, 5).join(', ')));
    var RESERVED = ['order', 'group', 'user', 'table', 'select', 'index', 'key', 'desc', 'limit', 'check', 'column', 'default', 'primary', 'references', 'from', 'where', 'to', 'by', 'date', 'time', 'timestamp', 'name', 'level', 'comment', 'type', 'value', 'values', 'rank', 'row'];
    var QO = db === 'mysql' ? '`' : db === 'mssql' ? '[' : '"', QC = db === 'mysql' ? '`' : db === 'mssql' ? ']' : '"';
    function qi(s) { return QO + String(s).split(QC).join(QC + QC) + QC; }
    var tableName = String(o.table || '').trim() || 'my_table';
    if (RESERVED.indexOf(tableName.toLowerCase()) >= 0) notes.push('ℹ️ ' + t('테이블 이름 "' + tableName + '" 은(는) 예약어일 수 있습니다. 모든 식별자는 따옴표로 감싸 두었습니다', 'Table name "' + tableName + '" may be a reserved word; all identifiers are quoted'));
    /* ---- 타입 추정 ---- */
    var info = names.map(function (nm, ix) {
      var vals = data.map(function (r) { return r[ix]; }), nonNull = vals.filter(function (x) { return x !== null && x !== ''; }), nulls = vals.length - nonNull.length;
      var kind = 'text', maxLen = 0, scale = 0, prec = 0;
      var isInt = nonNull.length && nonNull.every(function (x) { return (typeof x === 'number' && Number.isInteger(x)) || (typeof x === 'string' && /^-?(0|[1-9]\d*)$/.test(x.trim())); });
      var isNum = nonNull.length && nonNull.every(function (x) { return typeof x === 'number' || (typeof x === 'string' && /^-?(0|[1-9]\d*)(\.\d+)?$/.test(x.trim())); });
      var isBool = nonNull.length && nonNull.every(function (x) { return typeof x === 'boolean' || (typeof x === 'string' && /^(true|false)$/i.test(x.trim())); });
      var isDate = nonNull.length && nonNull.every(function (x) { return typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.trim()); });
      var isTs = nonNull.length && nonNull.every(function (x) { return typeof x === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(x.trim()); });
      var isDateMix = nonNull.length && nonNull.every(function (x) { return typeof x === 'string' && /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(x.trim()); });
      vals.forEach(function (x) { if (x !== null) maxLen = Math.max(maxLen, (typeof x === 'object' ? JSON.stringify(x) : String(x)).length); });
      if (isBool) kind = 'bool';
      else if (isInt && nonNull.every(function (x) { return String(x).trim().replace('-', '').length <= 18; })) { kind = nonNull.some(function (x) { return Math.abs(Number(x)) > 2147483647; }) ? 'bigint' : 'int'; }
      else if (isNum) { kind = 'decimal'; nonNull.forEach(function (x) { var s = String(x).trim().replace('-', ''), p = s.split('.'); prec = Math.max(prec, p[0].length + (p[1] ? p[1].length : 0)); scale = Math.max(scale, p[1] ? p[1].length : 0); }); }
      else if (isDate) kind = 'date';
      else if (isTs || isDateMix) kind = 'timestamp';
      else if (nonNull.some(function (x) { return x !== null && typeof x === 'object'; })) kind = 'json';
      if (kind === 'int' || kind === 'bigint') { if (nonNull.some(function (x) { return typeof x === 'string' && /^0\d/.test(x.trim()); })) kind = 'text'; }
      return { name: nm, kind: kind, nullable: nulls > 0 || !nonNull.length, maxLen: maxLen, prec: Math.max(prec, 1), scale: scale, nulls: nulls, sample: nonNull.length ? String(typeof nonNull[0] === 'object' ? JSON.stringify(nonNull[0]) : nonNull[0]).slice(0, 24) : '—', unique: nonNull.length === vals.length && new Set(nonNull.map(String)).size === nonNull.length };
    });
    function sqlType(c) {
      var len = c.maxLen <= 50 ? 50 : c.maxLen <= 100 ? 100 : c.maxLen <= 255 ? 255 : 0;
      switch (c.kind) {
        case 'int': return { mysql: 'INT', postgres: 'INTEGER', sqlite: 'INTEGER', mssql: 'INT', oracle: 'NUMBER(10)' }[db];
        case 'bigint': return { mysql: 'BIGINT', postgres: 'BIGINT', sqlite: 'INTEGER', mssql: 'BIGINT', oracle: 'NUMBER(19)' }[db];
        case 'decimal': { var p = Math.min(Math.max(c.prec + 2, 10), 38), s = Math.min(c.scale, p); return { mysql: 'DECIMAL(' + p + ',' + s + ')', postgres: 'NUMERIC(' + p + ',' + s + ')', sqlite: 'REAL', mssql: 'DECIMAL(' + p + ',' + s + ')', oracle: 'NUMBER(' + p + ',' + s + ')' }[db]; }
        case 'bool': return { mysql: 'TINYINT(1)', postgres: 'BOOLEAN', sqlite: 'INTEGER', mssql: 'BIT', oracle: 'NUMBER(1)' }[db];
        case 'date': return { mysql: 'DATE', postgres: 'DATE', sqlite: 'TEXT', mssql: 'DATE', oracle: 'DATE' }[db];
        case 'timestamp': return { mysql: 'DATETIME', postgres: 'TIMESTAMP', sqlite: 'TEXT', mssql: 'DATETIME2', oracle: 'TIMESTAMP' }[db];
        case 'json': return { mysql: 'JSON', postgres: 'JSONB', sqlite: 'TEXT', mssql: 'NVARCHAR(MAX)', oracle: 'CLOB' }[db];
        default: return len ? { mysql: 'VARCHAR(' + len + ')', postgres: 'VARCHAR(' + len + ')', sqlite: 'TEXT', mssql: 'NVARCHAR(' + len + ')', oracle: 'VARCHAR2(' + len + ')' }[db] : { mysql: 'TEXT', postgres: 'TEXT', sqlite: 'TEXT', mssql: 'NVARCHAR(MAX)', oracle: 'CLOB' }[db];
      }
    }
    var pkCol = info.filter(function (c) { return c.name === 'id' && c.unique && !c.nullable && (c.kind === 'int' || c.kind === 'bigint'); })[0];
    function lit(x, c) {
      if (x === null || x === undefined || (o.nullEmpty && x === '')) return 'NULL';
      if (c.kind === 'bool') { var b = (typeof x === 'boolean' ? x : /^true$/i.test(String(x).trim())); return (db === 'postgres') ? (b ? 'TRUE' : 'FALSE') : (b ? '1' : '0'); }
      if ((c.kind === 'int' || c.kind === 'bigint' || c.kind === 'decimal')) return String(x).trim();
      var s = typeof x === 'object' ? JSON.stringify(x) : String(x);
      if (c.kind === 'timestamp') s = s.trim().replace('T', ' ').replace(/Z$/, '');
      var esc = s.replace(/'/g, "''");
      if (db === 'mysql') esc = esc.replace(/\\/g, '\\\\');
      if (db === 'mssql' && c.kind !== 'date' && c.kind !== 'timestamp') return "N'" + esc + "'";
      if (db === 'oracle' && c.kind === 'date') return "DATE '" + s.trim() + "'";
      if (db === 'oracle' && c.kind === 'timestamp') return "TIMESTAMP '" + s.trim().replace('T', ' ') + "'";
      return "'" + esc + "'";
    }
    var out = [];
    if (o.create) {
      var defs = info.map(function (c) { return '  ' + qi(c.name) + ' ' + sqlType(c) + (c.nullable ? '' : ' NOT NULL') + (pkCol && pkCol === c ? ' PRIMARY KEY' : ''); });
      out.push('CREATE TABLE ' + qi(tableName) + ' (\n' + defs.join(',\n') + '\n);');
    }
    var per = o.batch === 'all' ? 1000 : Number(o.batch) || 50;
    if (db === 'mssql' && per > 1000) per = 1000;
    var colList = info.map(function (c) { return qi(c.name); }).join(', ');
    var head = 'INSERT ' + (o.stmt === 'ignore' ? (db === 'mysql' ? 'IGNORE ' : db === 'sqlite' ? 'OR IGNORE ' : '') : '') + 'INTO ' + qi(tableName) + ' (' + colList + ')';
    var tail = o.stmt === 'ignore' && db === 'postgres' ? ' ON CONFLICT DO NOTHING' : '';
    if (o.stmt === 'ignore' && (db === 'mssql' || db === 'oracle')) notes.push('⚠️ ' + t((db === 'mssql' ? 'SQL Server' : 'Oracle') + ' 에는 INSERT IGNORE 가 없어 일반 INSERT 로 만들었습니다. 중복은 MERGE 문이나 IGNORE_DUP_KEY 인덱스로 처리하세요', (db === 'mssql' ? 'SQL Server' : 'Oracle') + ' has no INSERT IGNORE, so a plain INSERT was generated; handle duplicates with MERGE or an IGNORE_DUP_KEY index'));
    for (var s0 = 0; s0 < data.length; s0 += per) {
      var chunk = data.slice(s0, s0 + per).map(function (r) { return '(' + info.map(function (c, ix) { return lit(r[ix], c); }).join(', ') + ')'; });
      if (db === 'oracle' && chunk.length > 1) out.push('INSERT ALL\n' + chunk.map(function (vv) { return '  INTO ' + qi(tableName) + ' (' + colList + ') VALUES ' + vv; }).join('\n') + '\nSELECT 1 FROM DUAL;');
      else out.push(head + (chunk.length > 1 ? '\nVALUES\n  ' + chunk.join(',\n  ') : ' VALUES ' + chunk[0]) + tail + ';');
    }
    if (db === 'mysql') notes.push('ℹ️ ' + t('MySQL 은 문자열의 역슬래시를 이스케이프(\\\\)로 처리하므로 \\ 를 \\\\ 로 바꿨습니다', 'MySQL treats backslashes in strings as escapes, so \\ was written as \\\\'));
    if (db === 'sqlite') notes.push('ℹ️ ' + t('SQLite 는 타입이 느슨합니다. 날짜는 TEXT(ISO 8601), 불리언은 0/1 로 저장합니다', 'SQLite typing is loose: dates are stored as ISO 8601 TEXT and booleans as 0 / 1'));
    if (info.some(function (c) { return c.kind === 'text' && /^\d+$/.test(c.sample) && c.sample.length > 1 && /^0/.test(c.sample); })) notes.push('ℹ️ ' + t('앞자리가 0 인 숫자(우편번호 등)는 문자열로 저장했습니다', 'Numbers with leading zeros (such as postal codes) are stored as text'));
    notes.push('ℹ️ ' + t('값은 문자열 리터럴로 이스케이프했지만 외부에서 받은 데이터를 실행하기 전에는 직접 검토하거나 파라미터 바인딩을 사용하세요', 'Values are escaped as string literals, but review untrusted data before running it or use parameter binding'));
    if (pkCol) notes.push('ℹ️ ' + t('"' + pkCol.name + '" 은(는) 값이 모두 고유한 정수라서 PRIMARY KEY 로 지정했습니다. 필요하면 수정하세요', '"' + pkCol.name + '" has unique integer values and was made the PRIMARY KEY; change it if needed'));
    return { _status: t('✅ ' + data.length + '행 · ' + names.length + '열 → ' + ({ mysql: 'MySQL', postgres: 'PostgreSQL', sqlite: 'SQLite', mssql: 'SQL Server', oracle: 'Oracle' })[db] + ' ' + Math.ceil(data.length / per) + '개 INSERT', '✅ ' + data.length + ' rows · ' + names.length + ' columns → ' + ({ mysql: 'MySQL', postgres: 'PostgreSQL', sqlite: 'SQLite', mssql: 'SQL Server', oracle: 'Oracle' })[db] + ', ' + Math.ceil(data.length / per) + ' INSERT statement(s)'), out: out.join('\n\n'), schema: { head: [['열', 'Column'], ['추정 타입', 'Type'], ['NULL 허용', 'Nullable'], ['빈 값 수', 'Nulls'], ['최대 길이', 'Max length'], ['예시 값', 'Sample']], rows: info.map(function (c) { return [c.name, sqlType(c), c.nullable ? 'YES' : 'NO', String(c.nulls), String(c.maxLen), c.sample]; }) }, issues: notes };
  }
});
