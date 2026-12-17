
/* QA MANTO - AD Control
   Importación de directivas desde Excel.
   Estado FAA separado del estado interno de revisión.
*/
(() => {
  'use strict';

  const KEY = 'adControl.records.v1';
  const SETTINGS = 'adControl.settings.v1';

  const $ = id => document.getElementById(id);

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));

  const columns = [
    'AD Number',
    'Subject Heading',
    'Subject',
    'Status',
    'CFR Part Reference',
    'Effective Date',
    'Service/Office',
    'Office of Primary Responsibility',
    'Docket Number',
    'Citation',
    'Citation Publish Date',
    'Make',
    'Model',
    'Product Type',
    'Product Subtype',
    'Affected AD',
    'Superseded AD',
    'Affected By',
    'Superseded By',
    'AC Reference',
    'AIR Policy Reference',
    'Additional Reference',
    'Summary',
    'Comments'
  ];

  const fields = [
    ['AD Number', 'number'],
    ['Subject Heading', 'subjectHeading'],
    ['Subject', 'subject'],
    ['Status', 'faaStatus'],
    ['CFR Part Reference', 'cfr'],
    ['Effective Date', 'effectiveDate'],
    ['Service/Office', 'serviceOffice'],
    ['Office of Primary Responsibility', 'primaryOffice'],
    ['Docket Number', 'docketNumber'],
    ['Citation', 'citation'],
    ['Citation Publish Date', 'publishDate'],
    ['Make', 'make'],
    ['Model', 'model'],
    ['Product Type', 'productType'],
    ['Product Subtype', 'productSubtype'],
    ['Affected AD', 'affectedAD'],
    ['Superseded AD', 'supersededAD'],
    ['Affected By', 'affectedBy'],
    ['Superseded By', 'supersededBy'],
    ['AC Reference', 'acReference'],
    ['AIR Policy Reference', 'airPolicyReference'],
    ['Additional Reference', 'additionalReference'],
    ['Summary', 'summary'],
    ['Comments', 'comments']
  ];

  let records = [];
  let settings = { fleetModel: '' };
  let toastTimer;

  function notify(message) {
    const el = $('ad-module-toast');
    if (!el) return;

    el.textContent = message;
    el.classList.remove('hidden');

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 4000);
  }

  function normalizeHeader(value) {
    return String(value ?? '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  }

  function parseDate(value) {
    if (value === null || value === undefined || value === '') {
      return '';
    }

    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) return '';
      return value.toISOString().slice(0, 10);
    }

    if (typeof value === 'number' || /^\d+(\.\d+)?$/.test(String(value).trim())) {
      const number = Number(value);

      if (number > 20000 && number < 100000) {
        const date = new Date(Date.UTC(1899, 11, 30) + number * 86400000);
        return date.toISOString().slice(0, 10);
      }

      if (number >= 1000000000 && number < 100000000000) {
        return new Date(number * 1000).toISOString().slice(0, 10);
      }

      if (number >= 100000000000) {
        return new Date(number).toISOString().slice(0, 10);
      }

      return '';
    }

    const text = String(value).trim();

    let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (match) {
      const date = new Date(+match[1], +match[2] - 1, +match[3]);
      if (
        date.getFullYear() === +match[1] &&
        date.getMonth() === +match[2] - 1 &&
        date.getDate() === +match[3]
      ) {
        return `${match[1]}-${String(+match[2]).padStart(2, '0')}-${String(+match[3]).padStart(2, '0')}`;
      }
      return '';
    }

    match = text.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/);

    if (match) {
      const date = new Date(+match[3], +match[1] - 1, +match[2]);

      if (
        date.getFullYear() === +match[3] &&
        date.getMonth() === +match[1] - 1 &&
        date.getDate() === +match[2]
      ) {
        return `${match[3]}-${String(+match[1]).padStart(2, '0')}-${String(+match[2]).padStart(2, '0')}`;
      }
    }

    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
  }

  function formatDate(value) {
    const normalized = parseDate(value);
    if (!normalized) return '—';

    const [year, month, day] = normalized.split('-');
    return `${day}/${month}/${year}`;
  }

  function getATA(subject) {
    const text = String(subject || '').toLowerCase();

    const rules = [
      ['21', ['air conditioning']],
      ['22', ['auto flight']],
      ['23', ['communication']],
      ['24', ['electrical']],
      ['25', ['equipment', 'furnishing']],
      ['26', ['fire']],
      ['27', ['flight control', 'aileron', 'rudder', 'elevator']],
      ['28', ['fuel']],
      ['29', ['hydraulic']],
      ['30', ['ice', 'rain protection']],
      ['31', ['indicating', 'recording']],
      ['32', ['landing gear']],
      ['33', ['light']],
      ['34', ['avionics', 'navigation', 'instrument']],
      ['35', ['oxygen']],
      ['36', ['pneumatic']],
      ['37', ['vacuum']],
      ['38', ['water', 'waste']],
      ['49', ['apu']],
      ['50', ['cargo']],
      ['52', ['door']],
      ['53', ['fuselage', 'structure']],
      ['54', ['nacelle', 'pylon']],
      ['55', ['stabilizer']],
      ['56', ['window']],
      ['57', ['wing']],
      ['61', ['propeller']],
      ['71', ['powerplant']],
      ['72', ['engine']],
      ['73', ['engine fuel']],
      ['74', ['ignition']],
      ['75', ['air system']],
      ['76', ['engine control']],
      ['77', ['engine indicating']],
      ['78', ['exhaust']],
      ['79', ['oil system']],
      ['80', ['starting system']]
    ];

    const result = rules.find(rule =>
      rule[1].some(word => text.includes(word))
    );

    return result ? result[0] : '--';
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(records));
      localStorage.setItem(SETTINGS, JSON.stringify(settings));
    } catch (error) {
      notify('No se pudieron guardar los registros en el navegador.');
    }
  }

  function load() {
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) || '[]');
      records = Array.isArray(stored) ? stored : [];
    } catch (error) {
      records = [];
    }

    try {
      settings = {
        ...settings,
        ...JSON.parse(localStorage.getItem(SETTINGS) || '{}')
      };
    } catch (error) {}

    records = records.map(record => ({
      ...record,
      number: record.number || '',
      faaStatus: record.faaStatus || (
        record.status === 'Pending' || record.status === 'Reviewed'
          ? ''
          : record.status || ''
      ),
      reviewStatus: record.reviewStatus ||
        (record.status === 'Reviewed' ? 'Reviewed' : 'Pending'),
      publishDate: parseDate(record.publishDate),
      effectiveDate: parseDate(record.effectiveDate),
      ata: getATA(record.subject || record.subjectHeading)
    }));

    save();
  }

  function html() {
    return `
      <section class="screen">
        ${window.QAMantoHeaderHTML ? window.QAMantoHeaderHTML() : ''}

        <div class="page ad-module-page">

          <div class="topbar">
            <div>
              <h2>AD Control</h2>
              <p class="ad-module-subtitle">
                Registro y seguimiento de directivas de aeronavegabilidad.
              </p>
            </div>
            <div class="topbar-actions">
              <button id="ad-back" class="btn btn-secondary" type="button">
                ← Dashboard
              </button>
            </div>
          </div>

          <div class="ad-module-metrics">
            <div class="finding-stat">
              <strong id="ad-total">0</strong>
              <span>Total registradas</span>
            </div>
            <div class="finding-stat">
              <strong id="ad-pending">0</strong>
              <span>Por revisar</span>
            </div>
            <div class="finding-stat">
              <strong id="ad-reviewed">0</strong>
              <span>Revisadas</span>
            </div>
          </div>

          <section class="data-source">
            <div class="source-head">
              <div class="source-title">
                <span class="status-dot active"></span>
                <div>
                  <div class="source-name">AD List</div>
                  <div class="source-meta">
                    Importa el archivo Excel para actualizar las directivas.
                  </div>
                </div>
              </div>

              <div class="source-actions">
                <button id="ad-import" class="btn btn-primary" type="button">
                  ↑ Importar Excel
                </button>

                <input
                  id="ad-excel-file"
                  type="file"
                  accept=".xlsx,.xls"
                  hidden
                >

                <button id="ad-add" class="btn btn-secondary" type="button">
                  ＋ Añadir AD
                </button>

                <button id="ad-export" class="btn btn-secondary" type="button">
                  ↓ Exportar CSV
                </button>
              </div>
            </div>
          </section>

          <section class="search-card">
            <div class="ad-module-filters">

              <div>
                <label for="ad-q">Buscar</label>
                <input id="ad-q" type="search"
                  placeholder="AD Number, subject, fabricante, modelo...">
              </div>

              <div>
                <label for="ad-make-filter">Fabricante</label>
                <select id="ad-make-filter">
                  <option value="all">Todos los fabricantes</option>
                </select>
              </div>

              <div>
                <label for="ad-model-filter">Aeronave / Modelo</label>
                <select id="ad-model-filter">
                  <option value="all">Todos los modelos</option>
                </select>
              </div>

              <div>
                <label for="ad-product-filter">Tipo de producto</label>
                <select id="ad-product-filter">
                  <option value="all">Todos los tipos</option>
                </select>
              </div>

              <div>
                <label for="ad-faa-status">Estado FAA</label>
                <select id="ad-faa-status">
                  <option value="all">Todos</option>
                </select>
              </div>

              <div>
                <label for="ad-status">Estado de revisión</label>
                <select id="ad-status">
                  <option value="all">Todos</option>
                  <option value="Pending">Pending</option>
                  <option value="Reviewed">Reviewed</option>
                </select>
              </div>

              <div>
                <label for="ad-year">Año de publicación</label>
                <select id="ad-year">
                  <option value="all">Todos los años</option>
                </select>
              </div>

            </div>
          </section>

          <section class="results-card">
            <div class="results-head">
              <h3>AD List</h3>
              <span id="ad-count" class="result-count"></span>
            </div>

            <div class="table-wrap">
              <table id="ad-table" class="ad-module-table">
                <thead>
                  <tr>
                    <th>AD Number</th>
                    <th>Make</th>
                    <th>Model</th>
                    <th>Subject</th>
                    <th>Effective Date</th>
                    <th>Status FAA</th>
                    <th>Review Status</th>
                  </tr>
                </thead>
                <tbody id="ad-body"></tbody>
              </table>
            </div>

            <div id="ad-empty" class="empty-results hidden">
              <strong>No se encontraron AD</strong>
              <span>Importa un Excel o modifica los filtros.</span>
            </div>
          </section>

        </div>

        <div id="ad-module-toast" class="toast hidden"
          role="status" aria-live="polite"></div>

        <div id="ad-detail-modal" class="ad-module-overlay hidden">
          <div class="ad-module-modal">
            <div class="ad-modal-head">
              <div>
                <div class="eyebrow">AIRWORTHINESS DIRECTIVE</div>
                <h2>AD Details</h2>
              </div>
              <button class="btn btn-secondary" data-ad-close>×</button>
            </div>
            <div id="ad-detail"></div>
            <div class="modal-actions">
              <button class="btn btn-secondary" data-ad-close>Cerrar</button>
            </div>
          </div>
        </div>

        <div id="ad-form-modal" class="ad-module-overlay hidden">
          <div class="ad-module-modal">
            <div class="ad-modal-head">
              <div>
                <div class="eyebrow">AD RECORD MANAGEMENT</div>
                <h2 id="ad-form-heading">Añadir registro AD</h2>
              </div>
              <button class="btn btn-secondary" data-ad-close>×</button>
            </div>

            <form id="ad-form">
              <input id="ad-id" type="hidden">

              <div class="ad-module-form-grid">
                <label>AD Number *
                  <input id="ad-number" required>
                </label>

                <label>Subject *
                  <input id="ad-subject" required>
                </label>

                <label>Make
                  <input id="ad-make">
                </label>

                <label>Model
                  <input id="ad-model">
                </label>

                <label>FAA Status
                  <input id="ad-faa-status-input">
                </label>

                <label>Review Status
                  <select id="ad-review-status">
                    <option>Pending</option>
                    <option>Reviewed</option>
                  </select>
                </label>

                <label>Effective Date
                  <input id="ad-effective" type="date">
                </label>

                <label>Citation Publish Date
                  <input id="ad-publish" type="date">
                </label>

                <label class="ad-span-two">Summary
                  <textarea id="ad-summary" rows="3"></textarea>
                </label>

                <label class="ad-span-two">Comments
                  <textarea id="ad-comments" rows="2"></textarea>
                </label>
              </div>

              <div class="modal-actions">
                <button type="button" class="btn btn-secondary"
                  data-ad-close>Cancelar</button>
                <button class="btn btn-primary">Guardar registro</button>
              </div>
            </form>
          </div>
        </div>

      </section>
    `;
  }

  function uniqueValues(field) {
    return [...new Set(
      records.map(record => String(record[field] || '').trim())
        .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b));
  }

  function fillFilter(id, values, label) {
    const select = $(id);
    if (!select) return;

    const previous = select.value;

    select.innerHTML =
      `<option value="all">${label}</option>` +
      values.map(value =>
        `<option value="${esc(value)}">${esc(value)}</option>`
      ).join('');

    select.value = values.includes(previous) ? previous : 'all';
  }

  function updateFilters() {
    fillFilter('ad-make-filter', uniqueValues('make'), 'Todos los fabricantes');
    fillFilter('ad-model-filter', uniqueValues('model'), 'Todos los modelos');
    fillFilter('ad-product-filter', uniqueValues('productType'), 'Todos los tipos');
    fillFilter('ad-faa-status', uniqueValues('faaStatus'), 'Todos');

    const years = [...new Set(
      records.map(record => String(record.publishDate || '').slice(0, 4))
        .filter(year => /^\d{4}$/.test(year))
    )].sort().reverse();

    fillFilter('ad-year', years, 'Todos los años');
  }

  function filtered() {
    const query = ($('ad-q')?.value || '').toLowerCase().trim();

    const filters = {
      make: $('ad-make-filter')?.value || 'all',
      model: $('ad-model-filter')?.value || 'all',
      productType: $('ad-product-filter')?.value || 'all',
      faaStatus: $('ad-faa-status')?.value || 'all',
      reviewStatus: $('ad-status')?.value || 'all',
      year: $('ad-year')?.value || 'all'
    };

    return records
      .filter(record => {
        const searchable = [
          record.number,
          record.subjectHeading,
          record.subject,
          record.make,
          record.model,
          record.productType,
          record.productSubtype,
          record.faaStatus,
          record.summary,
          record.cfr,
          record.docketNumber
        ].join(' ').toLowerCase();

        return !query || searchable.includes(query);
      })
      .filter(record => filters.make === 'all' || record.make === filters.make)
      .filter(record => filters.model === 'all' || record.model === filters.model)
      .filter(record => filters.productType === 'all' || record.productType === filters.productType)
      .filter(record => filters.faaStatus === 'all' || record.faaStatus === filters.faaStatus)
      .filter(record => filters.reviewStatus === 'all' || record.reviewStatus === filters.reviewStatus)
      .filter(record => filters.year === 'all' ||
        String(record.publishDate || '').slice(0, 4) === filters.year)
      .sort((a, b) =>
        String(b.publishDate || '').localeCompare(String(a.publishDate || ''))
      );
  }

  function render() {
    if (!$('ad-body')) return;

    updateFilters();

    const rows = filtered();

    $('ad-total').textContent = records.length;
    $('ad-pending').textContent =
      records.filter(record => record.reviewStatus === 'Pending').length;
    $('ad-reviewed').textContent =
      records.filter(record => record.reviewStatus === 'Reviewed').length;

    $('ad-count').textContent =
      `Mostrando ${rows.length} de ${records.length} registros`;

    $('ad-body').innerHTML = rows.map(record => `
      <tr data-ad-row="${esc(record.id)}">
        <td><b>${esc(record.number)}</b></td>
        <td>${esc(record.make || '—')}</td>
        <td>${esc(record.model || '—')}</td>
        <td>${esc(record.subject || record.subjectHeading || '—')}</td>
        <td>${formatDate(record.effectiveDate)}</td>
        <td>${esc(record.faaStatus || '—')}</td>
        <td>
          <select class="ad-row-status ${
            record.reviewStatus === 'Reviewed'
              ? 'ad-status-reviewed'
              : 'ad-status-pending'
          }" data-ad-state="${esc(record.id)}">
            <option value="Pending" ${
              record.reviewStatus === 'Pending' ? 'selected' : ''
            }>Pending</option>
            <option value="Reviewed" ${
              record.reviewStatus === 'Reviewed' ? 'selected' : ''
            }>Reviewed</option>
          </select>
        </td>
      </tr>
    `).join('');

    $('ad-table').classList.toggle('hidden', !rows.length);
    $('ad-empty').classList.toggle('hidden', !!rows.length);
  }

  function importExcel(file) {
    if (!file) return;

    if (!window.XLSX) {
      notify('No se encontró SheetJS. Verifica que la biblioteca XLSX esté cargada.');
      return;
    }

    const reader = new FileReader();

    reader.onload = event => {
      try {
        const workbook = XLSX.read(event.target.result, {
          type: 'array',
          cellDates: true
        });

        if (!workbook.SheetNames.length) {
          throw new Error('El archivo no contiene hojas.');
        }

        const sheet = workbook.Sheets[workbook.SheetNames[0]];

        const rows = XLSX.utils.sheet_to_json(sheet, {
          defval: '',
          raw: true
        });

        if (!rows.length) {
          throw new Error('La hoja seleccionada no contiene registros.');
        }

        const headerMap = new Map();

        Object.keys(rows[0]).forEach(header => {
          headerMap.set(normalizeHeader(header), header);
        });

        const required = [
          'AD Number',
          'Subject Heading',
          'Subject',
          'Status',
          'Make',
          'Model'
        ];

        const missing = required.filter(header =>
          !headerMap.has(normalizeHeader(header))
        );

        if (missing.length) {
          throw new Error(
            'Faltan encabezados obligatorios: ' + missing.join(', ')
          );
        }

        const existing = new Map(
          records.map(record => [
            String(record.number).trim().toLowerCase(),
            record
          ])
        );

        let added = 0;
        let updated = 0;
        let skipped = 0;

        const imported = rows.map(row => {
          const getValue = header => {
            const key = headerMap.get(normalizeHeader(header));
            return key ? row[key] : '';
          };

          const data = {};

          fields.forEach(([header, property]) => {
            data[property] = getValue(header);
          });

          data.number = String(data.number || '').trim();

          if (!data.number) {
            skipped++;
            return null;
          }

          data.publishDate = parseDate(data.publishDate);
          data.effectiveDate = parseDate(data.effectiveDate);

          const previous = existing.get(data.number.toLowerCase());

          const record = {
            ...data,
            id: previous?.id || `ad-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            reviewStatus: previous?.reviewStatus || 'Pending',
            notes: previous?.notes || '',
            createdAt: previous?.createdAt || new Date().toISOString(),
            ata: getATA(data.subject || data.subjectHeading)
          };

          if (previous) {
            updated++;
          } else {
            added++;
          }

          return record;
        }).filter(Boolean);

        const importedNumbers = new Set(
          imported.map(record => record.number.toLowerCase())
        );

        records = [
          ...records.filter(record =>
            importedNumbers.has(String(record.number).toLowerCase())
              ? false
              : !String(record.id).startsWith('demo-')
          ),
          ...imported
        ];

        save();
        render();

        notify(
          `Importación completada: ${added} nuevas, ${updated} actualizadas y ${skipped} omitidas.`
        );

      } catch (error) {
        console.error('[AD CONTROL IMPORT]', error);
        notify(error.message || 'No fue posible leer el archivo Excel.');
      }
    };

    reader.onerror = () => {
      notify('No fue posible abrir el archivo seleccionado.');
    };

    reader.readAsArrayBuffer(file);
  }

  function close() {
    document.querySelectorAll('.ad-module-overlay').forEach(element => {
      element.classList.add('hidden');
    });
  }

  function openForm(record = null) {
    $('ad-form').reset();

    $('ad-id').value = record?.id || '';
    $('ad-form-heading').textContent =
      record ? 'Editar registro AD' : 'Añadir registro AD';

    $('ad-number').value = record?.number || '';
    $('ad-subject').value = record?.subject || '';
    $('ad-make').value = record?.make || '';
    $('ad-model').value = record?.model || '';
    $('ad-faa-status-input').value = record?.faaStatus || '';
    $('ad-review-status').value = record?.reviewStatus || 'Pending';
    $('ad-effective').value = parseDate(record?.effectiveDate);
    $('ad-publish').value = parseDate(record?.publishDate);
    $('ad-summary').value = record?.summary || '';
    $('ad-comments').value = record?.comments || '';

    $('ad-form-modal').classList.remove('hidden');
  }

  function saveRecord(event) {
    event.preventDefault();

    const id = $('ad-id').value || `ad-${Date.now()}`;
    const old = records.find(record => record.id === id);

    const record = {
      ...(old || {}),
      id,
      number: $('ad-number').value.trim(),
      subject: $('ad-subject').value.trim(),
      make: $('ad-make').value.trim(),
      model: $('ad-model').value.trim(),
      faaStatus: $('ad-faa-status-input').value.trim(),
      reviewStatus: $('ad-review-status').value,
      effectiveDate: $('ad-effective').value,
      publishDate: $('ad-publish').value,
      summary: $('ad-summary').value.trim(),
      comments: $('ad-comments').value.trim(),
      ata: getATA($('ad-subject').value)
    };

    if (records.some(item =>
      item.id !== id &&
      item.number.toLowerCase() === record.number.toLowerCase()
    )) {
      return notify('Ya existe un registro con ese AD Number.');
    }

    records = old
      ? records.map(item => item.id === id ? record : item)
      : [...records, record];

    save();
    close();
    render();

    notify(old ? 'Registro actualizado.' : 'Registro guardado.');
  }

  function detail(id) {
    const record = records.find(item => item.id === id);
    if (!record) return;

    const detailFields = [
      ['AD Number', 'number'],
      ['Subject Heading', 'subjectHeading'],
      ['Subject', 'subject'],
      ['FAA Status', 'faaStatus'],
      ['Review Status', 'reviewStatus'],
      ['CFR Part Reference', 'cfr'],
      ['Effective Date', 'effectiveDate'],
      ['Service/Office', 'serviceOffice'],
      ['Office of Primary Responsibility', 'primaryOffice'],
      ['Docket Number', 'docketNumber'],
      ['Citation', 'citation'],
      ['Citation Publish Date', 'publishDate'],
      ['Make', 'make'],
      ['Model', 'model'],
      ['Product Type', 'productType'],
      ['Product Subtype', 'productSubtype'],
      ['Affected AD', 'affectedAD'],
      ['Superseded AD', 'supersededAD'],
      ['Affected By', 'affectedBy'],
      ['Superseded By', 'supersededBy'],
      ['AC Reference', 'acReference'],
      ['AIR Policy Reference', 'airPolicyReference'],
      ['Additional Reference', 'additionalReference']
    ];

    $('ad-detail').innerHTML = `
      <div class="ad-detail-number">${esc(record.number)}</div>

      <div class="ad-detail-grid">
        ${detailFields.map(([label, property]) => `
          <div class="ad-detail-field">
            <label>${esc(label)}</label>
            <div>${esc(
              property === 'effectiveDate' || property === 'publishDate'
                ? formatDate(record[property])
                : record[property] || '—'
            )}</div>
          </div>
        `).join('')}
      </div>

      <div class="ad-detail-section">
        <h3>Summary</h3>
        <p>${esc(record.summary || 'Sin descripción disponible.')}</p>
      </div>

      <div class="ad-detail-section">
        <h3>Comments</h3>
        <p>${esc(record.comments || 'Sin comentarios.')}</p>
      </div>

      <div class="modal-actions">
        <button id="ad-edit" class="btn btn-primary">
          Editar registro
        </button>
      </div>
    `;

    $('ad-detail-modal').classList.remove('hidden');

    $('ad-edit').onclick = () => {
      close();
      openForm(record);
    };
  }

  function exportCSV() {
    const rows = filtered();

    if (!rows.length) {
      return notify('No hay registros para exportar.');
    }

    const headers = [
      ...fields,
      ['Review Status', 'reviewStatus']
    ];

    const quote = value =>
      '"' + String(value ?? '').replace(/"/g, '""') + '"';

    const csv = '\uFEFF' + [
      headers.map(([header]) => quote(header)).join(','),
      ...rows.map(record =>
        headers.map(([, property]) => {
          const value = property === 'publishDate' ||
            property === 'effectiveDate'
            ? record[property]
            : record[property];

          return quote(value);
        }).join(',')
      )
    ].join('\r\n');

    const url = URL.createObjectURL(
      new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    );

    const link = document.createElement('a');
    link.href = url;
    link.download = `AD_Control_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();

    URL.revokeObjectURL(url);
    notify('Archivo CSV preparado.');
  }

  function init() {
    load();

    $('ad-back')?.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();

      if (typeof window.QAMantoNavigateDashboard === 'function') {
        window.QAMantoNavigateDashboard();
      } else {
        window.location.hash = '#dashboard';
      }
    });

    $('ad-import')?.addEventListener('click', () => {
      $('ad-excel-file')?.click();
    });

    $('ad-excel-file')?.addEventListener('change', event => {
      const file = event.target.files?.[0];

      if (file) importExcel(file);

      event.target.value = '';
    });

    $('ad-add')?.addEventListener('click', () => openForm());

    $('ad-export')?.addEventListener('click', exportCSV);

    [
      'ad-q',
      'ad-make-filter',
      'ad-model-filter',
      'ad-product-filter',
      'ad-faa-status',
      'ad-status',
      'ad-year'
    ].forEach(id => {
      $(id)?.addEventListener(
        id === 'ad-q' ? 'input' : 'change',
        render
      );
    });

    $('ad-form')?.addEventListener('submit', saveRecord);

    $('ad-body')?.addEventListener('change', event => {
      const select = event.target.closest('[data-ad-state]');
      if (!select) return;

      const record = records.find(item =>
        item.id === select.dataset.adState
      );

      if (record) {
        record.reviewStatus = select.value;
        save();
        render();
        notify(`AD ${record.number}: ${record.reviewStatus}.`);
      }
    });

    $('ad-body')?.addEventListener('click', event => {
      if (event.target.closest('[data-ad-state]')) return;

      const row = event.target.closest('[data-ad-row]');
      if (row) detail(row.dataset.adRow);
    });

    document.querySelectorAll('[data-ad-close]').forEach(button => {
      button.addEventListener('click', close);
    });

    document.querySelectorAll('.ad-module-overlay').forEach(element => {
      element.addEventListener('click', event => {
        if (event.target === element) close();
      });
    });

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') close();
    });

    render();
  }

  window.ADControlModule = {
    render: html,
    init
  };

})();
