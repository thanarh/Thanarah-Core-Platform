// Column matching and value cleanup, done in the browser; no row leaves for any AI service.
(function (root) {
  'use strict';
  // Exact SmartSoftPro names first, then common Arabic and English headings.
  const FIELDS = [
    ['patientNumber', 'رقم الملف', ['fileno', 'patientnumber', 'filenumber', 'mrn', 'رقمالملف']],
    ['fullName', 'اسم المريض', ['name', 'patientname', 'fullname', 'اسمالمريض', 'الاسم']],
    ['phone', 'الجوال', ['mobile1no', 'mobile', 'mobileno', 'phone', 'الجوال', 'رقمالجوال']],
    ['nationalId', 'رقم الهوية', ['idcardnumber', 'idnumber', 'nationalid', 'iqama', 'رقمالهوية']],
    ['dateOfBirth', 'تاريخ الميلاد', ['birthdate', 'dob', 'dateofbirth', 'تاريخالميلاد']],
    ['gender', 'الجنس', ['gender', 'sex', 'الجنس']],
  ];
  const normal = (key) => String(key).toLowerCase().replace(/[\s_-]+/g, '');

  function suggest(columns) {
    const mapping = {};
    for (const [field, , aliases] of FIELDS) {
      const alias = aliases.find((a) => columns.some((c) => normal(c) === a));
      mapping[field] = alias ? columns.find((c) => normal(c) === alias) : '';
    }
    return mapping;
  }

  const latinDigits = (value) =>
    value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));

  function birthDate(value) {
    const text = latinDigits(value);
    let date = '';
    let match;
    if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(text)) {
      // A stored local midnight arrives as the previous evening in UTC; read it in Riyadh time.
      const time = Date.parse(text);
      if (!Number.isNaN(time)) date = new Date(time + 3 * 3600000).toISOString().slice(0, 10);
    } else if ((match = text.match(/^(\d{4})-(\d{2})-(\d{2})/))) {
      date = `${match[1]}-${match[2]}-${match[3]}`;
    } else if ((match = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/))) {
      date = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
    }
    const parsed = new Date(`${date}T00:00:00Z`);
    const real = !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
    // Years before 1900 are Hijri or placeholders; leave them for the clinic to enter.
    return real && date >= '1900' && parsed.getTime() <= Date.now() ? date : '';
  }

  function phone(value) {
    const text = latinDigits(value);
    const digits = text.replace(/\D/g, '');
    return /^\+?[0-9][0-9 ().-]*$/.test(text) && digits.length >= 5 && digits.length <= 15
      ? text
      : '';
  }

  /** Returns the record to import and the values that could not be carried over. */
  function patient(row, mapping, index) {
    const read = (field) => {
      const value = mapping[field] ? row[mapping[field]] : '';
      return value === null || value === undefined ? '' : String(value).trim();
    };
    const record = {};
    const warnings = [];
    record.patientNumber = read('patientNumber');
    if (!record.patientNumber) {
      record.patientNumber = `IMP-${String(index + 1).padStart(5, '0')}`;
      warnings.push('بلا رقم ملف؛ أعطي رقمًا مؤقتًا');
    }
    for (const field of ['fullName', 'nationalId', 'gender']) {
      if (read(field)) record[field] = read(field);
    }
    for (const [field, label, convert] of [
      ['phone', 'الجوال', phone],
      ['dateOfBirth', 'تاريخ الميلاد', birthDate],
    ]) {
      const value = read(field);
      if (!value) continue;
      if (convert(value)) record[field] = convert(value);
      else warnings.push(`${label} غير مفهوم (${value}) ولن يُنقل`);
    }
    return { record, warnings };
  }

  function csv(rows) {
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    const cell = (value) => {
      let text = value === null || value === undefined ? '' : String(value);
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    return (
      '\uFEFF' +
      [columns, ...rows.map((row) => columns.map((c) => row[c]))]
        .map((line) => line.map(cell).join(','))
        .join('\r\n')
    );
  }

  function parseFile(text) {
    const data = JSON.parse(text);
    if (data?.format !== 'thanarah-pull' || !Array.isArray(data.datasets)) throw new Error('format');
    return data.datasets.filter(
      (set) =>
        typeof set?.name === 'string' &&
        Array.isArray(set.rows) &&
        set.rows.length &&
        set.rows.every((row) => row && typeof row === 'object' && !Array.isArray(row)),
    );
  }

  const api = { FIELDS, suggest, patient, csv, parseFile };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ThanarahPullMap = api;
})(this);
