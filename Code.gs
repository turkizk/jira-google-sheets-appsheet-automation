/**
 * PUBLIC PORTFOLIO COPY
 * Sensitive organization-specific values have been generalized.
 * Before running in your own Jira environment, replace:
 * - JIRA_PROJECT with your own Jira project key (Script Properties)
 * - customfield_REPLACE_ME values with your own custom field IDs
 * - FINAL_STATUS_1/2/3 with your own terminal status names
 * - all generic column labels with labels appropriate for your own workflow
 * Credentials must be stored in Script Properties, never in this source file.
 */

/**
 * Jira Cloud -> Google Sheets / Issue Tracker
 *
 * KURULUM
 * 1. Bu dosyanın tamamını Apps Script projenizin Code.gs dosyasına yapıştırın.
 * 2. Proje Ayarları > Komut dosyası özellikleri / Script properties:
 *    JIRA_BASE_URL   = https://sirketiniz.atlassian.net
 *    JIRA_EMAIL      = Jira hesabınızın e-posta adresi
 *    JIRA_API_TOKEN  = Atlassian API token
 *    SPREADSHEET_ID  = hedef Google e-tablo ID'si (URL'nin /d/ ve /edit arası)
 *    JIRA_PROJECT    = DEMO             (isteğe bağlı; kendi proje anahtarınız)
 *    SHEET_NAME      = Jira_Issues    (isteğe bağlı; hedef sekme adı)
 *    CREATED_FIELD   = created        (isteğe bağlı; gerçek tarih alanı)
 *    FULL_REFRESH_HOURS = 24          (isteğe bağlı; 0 = günlük tarama kapalı)
 * 3. kurulum() fonksiyonunu bir kez çalıştırıp Google izinlerini verin.
 *
 * Scope içeren token için JIRA_BASE_URL:
 * https://api.atlassian.com/ex/jira/CLOUD_ID
 * Token'ın Jira arama/issue ve yorum okuma yetkileri bulunmalıdır.
 * Internal yorumlar için token'ın sahibi hesap bu yorumları Jira'da görebilmelidir.
 *
 * İlk aktarım tüm sayfaları tarar; durum/tarih filtresi yoktur. Sonrasında
 * 10 dakikada bir yeni/değişmiş talepler eklenir veya aynı satırda yenilenir.
 * Her çalışmada FINAL_STATUS_1, FINAL_STATUS_2 ve FINAL_STATUS_3 dışında kalan mevcut
 * satırların statü ve kapanma tarihleri ayrıca kontrol edilir (E sütununa göre).
 * Değişiklik varsa D:E aynı satırda yenilenir; yeni bir satır oluşturulmaz.
 * E sütununda bu üç son statüden biri varsa mevcut satır bütün otomatik
 * taramalarda korunur: detay, statü ve yorum için ek Jira isteği yapılmaz.
 * Yeni talepler, son statüde olsalar bile, Sheet'te yoksa bir kez eklenir.
 * Ana arama yalnız anahtarları listeler; detaylar sadece yeni/açık kayıtlar
 * için okunur. Tam tarama kapanmış satırların anahtarlarını yine görebilir.
 * Jira'da tekrar açılan bir kaydın takibi için Sheet'teki E hücresini de
 * son statü dışında bir değere getirin. E sütunu bu kararın kaynağıdır.
 * Kontrol 100'er kayıtla yapılır; süre dolunca sonraki tetikleme kaldığı yerden
 * devam eder. Çok büyük tablolarda uygun satırlar birden fazla çalışmada kontrol edilir.
 * Toplu statü okuması boş dönerse anahtarlarla JQL araması denenir.
 * Hiç statü okunamazsa erişim kontrolü loglanır; tarama başarılı sayılmaz.
 * checkJiraAccess() ilk/son uygun kaydı tabloya yazmadan test eder.
 * Bu sürüme geçince kurulum() çalıştırın; mevcut tetikleyici çoğaltılmaz.
 * Süre yaklaşınca tamamlanan talepler kaydedilir; sonraki tetikleme devam eder.
 * Günlük tam tarama, geciken indeks ve sonradan görünür olan eski talepler
 * için ek kontroldür. Jira'dan silinen/taşınan kayıtlar tablodan silinmez.
 * C sütunu created_on; D sütunu closed_on (Jira resolutiondate) alanıdır.
 * Resolution tarihi olmayan taleplerde closed_on boş bırakılır.
 * E sütunu status (Jira status.name); M sütunu reporter.displayName alanıdır.
 * N: Assignee (displayName), O: Custom Field 7 (customfield_REPLACE_ME),
 * P: Yorumlar (internal ve müşteriye açık tüm erişilebilir yorumlar).
 * Her yorum, eskiden yeniye, "Konuşmacı : Yorum" olarak aynı hücreye yazılır.
 * Yorumların tüm sayfaları ayrı endpoint'ten okunur; arama içindeki özet kullanılmaz.
 * Yorumlar tamamen okunmadan ilgili satır yazılmaz; hata mevcut yorumları silmez.
 * 50.000 karakteri aşan yorum hücresi kırpılmaz; ilgili talep hata ile bildirilir.
 * Önceki 10/11/12/13 sütunlu sürümler otomatik yükseltilir. Yeni kolonlar
 * fiziksel olarak eklenir; sağdaki kullanıcı kolonları korunur ve sağa kayar.
 * İlk yükseltmede yeni/açık taleplerin yeni alanları doldurulur;
 * E sütununda son statü bulunan mevcut satırlar yükseltmede de korunur.
 * A:P script tarafından yönetilir; çalışırken fiziksel satır sıralamayın.
 * Tarihler gerçek tarih hücresidir; e-tablonun saat diliminde görünür.
 * JIRA_SYNC_STATE otomatik oluşur; token veya API ayarı değildir.
 */

const JIRA_SYNC = Object.freeze({
  STATE_KEY: 'JIRA_SYNC_STATE',
  HANDLER: 'syncJiraIssues',
  PAGE_SIZE: 100,
  WRITE_BATCH_SIZE: 5,
  COMMENT_PAGE_SIZE: 100,
  MAX_CELL_CHARS: 50000,
  RUN_MS: 4 * 60 * 1000,
  STATUS_RUN_MS: 60 * 1000,
  STATUS_BATCH_SIZE: 100,
  STATUS_SKIP_NAMES: Object.freeze(['FINAL_STATUS_1', 'FINAL_STATUS_2', 'FINAL_STATUS_3']),
  OVERLAP_MS: 60 * 60 * 1000,
  HEADERS: [
    'issue key', 'summary', 'created_on', 'closed_on', 'status', 'Custom Field 1',
    'Custom Field 2', 'Custom Field 3', 'Custom Field 4',
    'Custom Field 5', 'Custom Field 6', 'Custom Field 8', 'reporter',
    'assignee', 'Custom Field 7', 'Comments'
  ],
  PRICE_FIELD: 'customfield_REPLACE_ME',
  CUSTOM_FIELDS: [
    'customfield_REPLACE_ME', // F: Custom Field 1
    'customfield_REPLACE_ME', // G: Custom Field 2
    'customfield_REPLACE_ME', // H: Custom Field 3
    'customfield_REPLACE_ME', // I: Custom Field 4
    'customfield_REPLACE_ME', // J: Custom Field 5
    'customfield_REPLACE_ME', // K: Custom Field 6
    'customfield_REPLACE_ME'  // L: Custom Field 8
  ]
});

/** İlk çalıştırılacak fonksiyon. Tek hesap üzerinden kurun. */
function kurulum() {
  const cfg = htConfig_();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    htSheet_(cfg);
    const triggers = ScriptApp.getProjectTriggers()
      .filter(t => t.getHandlerFunction() === JIRA_SYNC.HANDLER);
    // Yeniden kurulum aynı hesapta ikinci bir zamanlayıcı oluşturmaz.
    if (!triggers.length) {
      ScriptApp.newTrigger(JIRA_SYNC.HANDLER).timeBased().everyMinutes(10).create();
    }
    triggers.slice(1).forEach(t => ScriptApp.deleteTrigger(t));
  } finally {
    lock.releaseLock();
  }
  syncJiraIssues();
}

/** Tetikleyici bunu çağırır; elle de çalıştırabilirsiniz. */
function syncJiraIssues() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    console.log('Başka bir aktarım çalışıyor; bu tetikleme atlandı.');
    return;
  }
  const deadline = Date.now() + JIRA_SYNC.RUN_MS;
  const props = PropertiesService.getScriptProperties();
  let state;
  try {
    const cfg = htConfig_();
    const sheet = htSheet_(cfg);
    const target = JSON.stringify([
      cfg.base, cfg.spreadsheetId, sheet.getSheetId(), cfg.project, cfg.createdField
    ]);
    const saved = props.getProperty(JIRA_SYNC.STATE_KEY);
    state = saved ? JSON.parse(saved) : null;
    if (state && (state.version !== 1 || state.target !== target)) {
      throw new Error('Hedef/proje/alan ayarları değişmiş. Doğru sekmeyi seçip ' +
        'rescanAllIssues() çalıştırın. Farklı proje için boş bir sekme kullanın.');
    }
    if (!state || (sheet.getLastRow() <= 1 &&
        (state.watermark || (state.cycle && state.cycle.processed > 0)))) {
      state = {
        version: 1, target: target, columns: JIRA_SYNC.HEADERS.length,
        watermark: 0, lastFullAt: 0, cycle: null
      };
    }
    if (state.columns !== JIRA_SYNC.HEADERS.length) {
      // Kolon düzeni değişti; eski kayıtların yeni alanları da doldurulur.
      state.columns = JIRA_SYNC.HEADERS.length;
      state.watermark = 0;
      state.lastFullAt = 0;
      state.cycle = null;
      console.log('Kolon düzeni güncellendi; son statülü mevcut satırlar korunarak taranacak.');
    }
    if (state.retryAt && Date.now() < state.retryAt) {
      console.log('Jira bekleme süresi devam ediyor: ' + new Date(state.retryAt).toISOString());
      return;
    }
    htSyncIssues_(cfg, sheet, props, state, deadline - JIRA_SYNC.STATUS_RUN_MS);
    htRefreshStatuses_(cfg, sheet, props, state, deadline);
  } catch (err) {
    // Başarılı tarama zamanı hata durumunda ileri alınmaz.
    if (state) {
      state.lastError = new Date().toISOString() + ' ' + String(err.message).slice(0, 1000);
      if (err.retryAt) state.retryAt = err.retryAt;
      htSave_(props, state);
    }
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function htSyncIssues_(cfg, sheet, props, state, deadline) {
  const index = htRowIndex_(sheet);
  if (!state.cycle) {
    const now = Date.now();
    const full = !state.watermark || (cfg.fullHours > 0 &&
      now - state.lastFullAt >= cfg.fullHours * 60 * 60 * 1000);
    let jql = 'project = ' + htJqlString_(cfg.project);
    if (!full) {
      // Tırnaksız sayı: Jira JQL'de epoch milisaniye. Saat dilimine bağlı değil.
      // Son başarılı taramanın BAŞLANGICINDAN geriye bir saat örtüşme bırakılır.
      jql += ' AND updated >= ' + Math.max(0, state.watermark - JIRA_SYNC.OVERLAP_MS);
    }
    state.cycle = {
      mode: full ? 'TAM' : 'GUNCELLEME', startedAt: now,
      jql: jql + ' ORDER BY created ASC, key ASC',
      token: null, processed: 0, skippedFinal: 0, doneKeys: []
    };
    htSave_(props, state);
  }

  while (Date.now() < deadline - 20000) {
    const cycle = state.cycle;
    const body = {
      jql: cycle.jql, maxResults: JIRA_SYNC.PAGE_SIZE,
      // Kapanmış mevcut kayıtların alanlarını ve yorumlarını yeniden okuma.
      // İlk arama yalnız keşif içindir; yerel E filtresinden sonra detay alınır.
      fields: ['key']
    };
    if (cycle.token) body.nextPageToken = cycle.token;
    let page;
    try {
      page = htJira_(cfg, body, deadline);
    } catch (err) {
      // Eski bir sayfa token'ı geçersizleşirse aynı sorguyu baştan tara.
      // Upsert sayesinde önceden yazılmış talepler çoğaltılmaz.
      if (cycle.token && err.httpStatus === 400 && /token/i.test(err.message)) {
        cycle.token = null;
        cycle.processed = 0;
        cycle.skippedFinal = 0;
        cycle.doneKeys = [];
        htSave_(props, state);
        console.log('Sayfalama token süresi dolmuş/geçersiz; sonraki çalışmada tarama baştan devam edecek.');
        return;
      }
      throw err;
    }
    if (!page || !Array.isArray(page.issues)) {
      throw new Error('Jira yanıtında issues dizisi yok. İlerleme kaydedilmedi.');
    }
    const next = page.nextPageToken || null;
    if ((page.isLast === false && !next) || (next && next === cycle.token)) {
      throw new Error('Jira sayfalama yanıtı tutarsız. Mevcut sayfa sonraki çalışmada yeniden denenecek.');
    }
    // Tamamlanmış anahtarları sakla: 100 talebin tüm yorumlarını tek çalışmada
    // bitirmek zorunlu değildir. Yarım kalan talebin yorumları yeniden okunur.
    const done = new Set(cycle.doneKeys || []);
    const frozen = page.issues.filter(issue => !done.has(issue.key) && index.finalKeys.has(issue.key));
    if (frozen.length) {
      frozen.forEach(issue => done.add(issue.key));
      cycle.skippedFinal = (cycle.skippedFinal || 0) + frozen.length;
      cycle.doneKeys = Array.from(done);
      htSave_(props, state);
    }
    const keys = page.issues.filter(issue => !done.has(issue.key)).map(issue => issue.key);
    const details = htFetchIssueDetails_(cfg, keys, deadline);
    const pending = keys.map(key => details.get(key));
    const live = keys.length ? htFetchStatuses_(cfg, keys, deadline) : new Map();
    for (let offset = 0; offset < pending.length;) {
      const ready = [];
      const comments = new Map();
      let commentError = null;
      for (const issue of pending.slice(offset, offset + JIRA_SYNC.WRITE_BATCH_SIZE)) {
        if (Date.now() >= deadline - 20000) break;
        try {
          const text = htFetchComments_(cfg, issue.key, deadline);
          if (text === null) break; // Süre doldu; eksik yorum metnini yazma.
          comments.set(issue.key, text);
          ready.push(issue);
        } catch (err) {
          commentError = err;
          break;
        }
      }
      if (ready.length) {
        htUpsert_(sheet, index, ready, cfg, live, comments);
        // Önce hücreleri kalıcı yaz, sonra ilerlemeyi kaydet.
        SpreadsheetApp.flush();
        ready.forEach(issue => done.add(issue.key));
        cycle.doneKeys = Array.from(done);
        cycle.processed += ready.length;
        offset += ready.length;
        delete state.lastError;
        delete state.retryAt;
        htSave_(props, state);
      }
      if (commentError) throw commentError;
      if (!ready.length || Date.now() >= deadline - 20000) {
        console.log('Yorum aktarımı süre nedeniyle duraklatıldı; tamamlanan talepler kaydedildi.');
        return;
      }
    }
    cycle.token = next;
    cycle.doneKeys = [];
    delete state.lastError;
    delete state.retryAt;
    console.log(cycle.mode + ': bu taramada ' + cycle.processed + ' kayıt işlendi; ' +
      (cycle.skippedFinal || 0) + ' mevcut kayıt E sütunundaki son statüsü nedeniyle atlandı.');

    if (page.isLast === true || !next) {
      state.watermark = cycle.startedAt;
      state.lastSuccessAt = new Date().toISOString();
      state.lastCycleMode = cycle.mode;
      state.lastCycleCount = cycle.processed;
      state.lastCycleSkippedFinal = cycle.skippedFinal || 0;
      if (cycle.mode === 'TAM') state.lastFullAt = Date.now();
      state.cycle = null;
      htSave_(props, state);
      console.log('Tarama tamamlandı. Sonraki kontrol yaklaşık 10 dakika sonra.');
      return;
    }
    htSave_(props, state);
  }
  console.log('Bu çalışmanın süre bütçesi doldu; sonraki tetikleme kaldığı sayfadan devam edecek.');
}

/** Anahtarları baştan tarar; E sütununda son statü bulunan mevcut satırları korur. */
function rescanAllIssues() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    PropertiesService.getScriptProperties().deleteProperty(JIRA_SYNC.STATE_KEY);
  } finally {
    lock.releaseLock();
  }
  syncJiraIssues();
}

/** Yalnız bu aktarımın, mevcut kullanıcıya ait tetikleyicilerini kaldırır. */
function stopJiraSync() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === JIRA_SYNC.HANDLER)
    .forEach(t => ScriptApp.deleteTrigger(t));
  console.log('Otomatik tetikleme durduruldu. Yeniden başlatmak için kurulum() çalıştırın.');
}

/** API token'ını yazdırmadan aktarım durumunu gösterir. */
function showSyncStatus() {
  const raw = PropertiesService.getScriptProperties().getProperty(JIRA_SYNC.STATE_KEY);
  if (!raw) return console.log('Henüz aktarım başlamamış.');
  const state = JSON.parse(raw);
  console.log(JSON.stringify({
    aktifTarama: state.cycle ? state.cycle.mode : null,
    aktifTaramadaIslenen: state.cycle ? state.cycle.processed : null,
    aktifTaramadaSonStatuNedeniyleAtlanan: state.cycle ? (state.cycle.skippedFinal || 0) : null,
    mevcutSayfadaTamamlanan: state.cycle ? (state.cycle.doneKeys || []).length : null,
    sonBasariliBitis: state.lastSuccessAt || null,
    sonTaramaTuru: state.lastCycleMode || null,
    sonTaramaKayitSayisi: state.lastCycleCount == null ? null : state.lastCycleCount,
    sonTaramadaSonStatuNedeniyleAtlanan: state.lastCycleSkippedFinal == null ? null : state.lastCycleSkippedFinal,
    sonrakiDenemeEnErken: state.retryAt ? new Date(state.retryAt).toISOString() : null,
    statuKontrolSonrakiSatir: state.statusNextRow || 2,
    sonStatuKontrolu: state.lastStatusCheckAt || null,
    sonTamStatuKontrolu: state.lastStatusFullAt || null,
    sonStatuKontrolundeOkunan: state.lastStatusRead == null ? null : state.lastStatusRead,
    sonStatuKontrolundeDegisen: state.lastStatusChanged == null ? null : state.lastStatusChanged,
    sonHata: state.lastError || null
  }, null, 2));
}

function htConfig_() {
  const p = PropertiesService.getScriptProperties().getProperties();
  const required = ['JIRA_BASE_URL', 'JIRA_EMAIL', 'JIRA_API_TOKEN', 'SPREADSHEET_ID'];
  const missing = required.filter(k => !p[k] || !p[k].trim());
  if (missing.length) throw new Error('Eksik Script properties: ' + missing.join(', '));
  const base = p.JIRA_BASE_URL.trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^/?#@]+(?:\/ex\/jira\/[a-zA-Z0-9-]+)?$/.test(base)) {
    throw new Error('JIRA_BASE_URL: https://sirket.atlassian.net veya https://api.atlassian.com/ex/jira/CLOUD_ID olmalı.');
  }
  const fullHours = p.FULL_REFRESH_HOURS ? Number(p.FULL_REFRESH_HOURS) : 24;
  if (!Number.isFinite(fullHours) || fullHours < 0) {
    throw new Error('FULL_REFRESH_HOURS sıfır veya pozitif sayı olmalı.');
  }
  const createdField = (p.CREATED_FIELD || 'created').trim();
  if (!/^(created|customfield_\d+)$/.test(createdField)) {
    throw new Error('CREATED_FIELD için created veya customfield_REPLACE_ME gibi gerçek bir alan ID kullanın.');
  }
  return {
    base: base, email: p.JIRA_EMAIL.trim(), token: p.JIRA_API_TOKEN.trim(),
    spreadsheetId: p.SPREADSHEET_ID.trim(), project: (p.JIRA_PROJECT || 'HT').trim(),
    sheetName: (p.SHEET_NAME || 'Jira_Issues').trim(), createdField: createdField,
    fullHours: fullHours
  };
}

function htSheet_(cfg) {
  const ss = SpreadsheetApp.openById(cfg.spreadsheetId);
  let sheet = ss.getSheetByName(cfg.sheetName);
  if (!sheet) sheet = ss.insertSheet(cfg.sheetName);
  const width = JIRA_SYNC.HEADERS.length;
  if (sheet.getMaxColumns() < width) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), width - sheet.getMaxColumns());
  }
  if (!sheet.getLastRow()) {
    sheet.getRange(1, 1, 1, width).setValues([JIRA_SYNC.HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    return sheet;
  }

  const actual = sheet.getRange(1, 1, 1, width).getDisplayValues()[0];
  if (JSON.stringify(actual) === JSON.stringify(JIRA_SYNC.HEADERS)) return sheet;

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const old13Headers = JIRA_SYNC.HEADERS.slice(0, 13);
  const old12Headers = old13Headers.filter(h => h !== 'status');
  const old11Headers = old12Headers.filter(h => h !== 'closed_on');
  const old13 = same(actual.slice(0, 13), old13Headers);
  const old12 = same(actual.slice(0, 12), old12Headers);
  const old11 = same(actual.slice(0, 11), old11Headers);
  const old10 = same(actual.slice(0, 10), old11Headers.slice(0, 10)) &&
    sheet.getRange(1, 11, sheet.getLastRow(), 1).isBlank();
  if (!old13 && !old12 && !old11 && !old10) {
    throw new Error('Başlıklar beklenen düzende değil. A1:P1 yeni düzene veya ' +
      'önceki 10/11/12/13 sütunlu düzene uymalı. Önceki 10 sütunlu düzende K boş olmalı.');
  }

  // Fiziksel kolon eklemek mevcut verileri ve sağdaki ek kolonları korur.
  if (!old13) {
    if (!old12) sheet.insertColumnAfter(3); // D: closed_on
    sheet.insertColumnAfter(4); // E: status
  }
  sheet.insertColumnsAfter(13, 3); // N:P; mevcut kullanıcı kolonlarını sağa kaydır.
  sheet.getRange(1, 1, 1, width).setValues([JIRA_SYNC.HEADERS]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  console.log('Yeni kolonlar eklendi; mevcut ek kolonlar sağa kaydırıldı.');
  return sheet;
}

function htRowIndex_(sheet) {
  const last = sheet.getLastRow();
  const rows = new Map();
  const finalKeys = new Set();
  const finalNames = new Set(JIRA_SYNC.STATUS_SKIP_NAMES.map(htStatusKey_));
  if (last > 1) {
    // A:E tek toplu okumayla alınır; satır başına Sheet/Jira isteği yapılmaz.
    sheet.getRange(2, 1, last - 1, 5).getDisplayValues().forEach((r, i) => {
      const key = r[0].trim();
      if (!key) return;
      if (rows.has(key)) throw new Error('A sütununda yinelenen issue key var: ' + key);
      rows.set(key, i + 2);
      if (finalNames.has(htStatusKey_(r[4]))) finalKeys.add(key);
    });
  }
  return { rows: rows, finalKeys: finalKeys, nextRow: last + 1 };
}

function htUpsert_(sheet, index, issues, cfg, currentStatuses, comments) {
  const writes = new Map();
  issues.forEach(issue => {
    if (index.finalKeys.has(issue.key)) return;
    if (!issue.key || !issue.fields) throw new Error('Jira kaydında key veya fields eksik.');
    if (!comments || !comments.has(issue.key)) {
      throw new Error(issue.key + ': yorumlar tamamen okunmadan satır güncellenemez.');
    }
    let row = index.rows.get(issue.key);
    // Ek statü isteği bu kaydı döndürmezse mevcut D:E hücrelerini koru.
    // Yeni kayıtlar yine arama verisiyle eklenir ve sonraki statü turunda kontrol edilir.
    const currentStatusFields = currentStatuses && currentStatuses.get(issue.key);
    const previousStatus = row && currentStatuses && (!currentStatusFields ||
      !currentStatusFields.status || !Object.prototype.hasOwnProperty.call(currentStatusFields, 'resolutiondate'))
      ? sheet.getRange(row, 4, 1, 2).getValues()[0] : null;
    if (!row) {
      row = index.nextRow++;
      index.rows.set(issue.key, row);
    }
    const issueFields = Object.assign({}, issue.fields, currentStatusFields || {});
    const rawDate = htFieldText_(issueFields[cfg.createdField]);
    const date = rawDate ? new Date(rawDate) : null;
    const rawClosedDate = htFieldText_(issueFields.resolutiondate);
    const closedDate = rawClosedDate ? new Date(rawClosedDate) : null;
    const values = [
      htCell_(issue.key), htCell_(htFieldText_(issueFields.summary)),
      date && Number.isFinite(date.getTime()) ? date : htCell_(rawDate),
      closedDate && Number.isFinite(closedDate.getTime()) ? closedDate : htCell_(rawClosedDate),
      htCell_(issueFields.status && issueFields.status.name || '')
    ].concat(JIRA_SYNC.CUSTOM_FIELDS.map(id => htCell_(htFieldText_(issueFields[id]))),
      [
        htCell_(issueFields.reporter && issueFields.reporter.displayName || ''), // M
        htCell_(issueFields.assignee && issueFields.assignee.displayName || ''), // N
        htCell_(htFieldText_(issueFields[JIRA_SYNC.PRICE_FIELD])), // O
        htCell_(comments.get(issue.key)) // P
      ]);
    if (previousStatus) {
      if (!currentStatusFields || !Object.prototype.hasOwnProperty.call(currentStatusFields, 'resolutiondate')) {
        values[3] = previousStatus[0];
      }
      if (!currentStatusFields || !currentStatusFields.status) values[4] = htCell_(previousStatus[1]);
    }
    writes.set(row, values);
  });
  if (!writes.size) return;
  const entries = Array.from(writes.entries()).sort((a, b) => a[0] - b[0]);
  const lastNeeded = entries[entries.length - 1][0];
  if (lastNeeded > sheet.getMaxRows()) {
    sheet.insertRowsAfter(sheet.getMaxRows(), lastNeeded - sheet.getMaxRows());
  }
  // Bitişik satırları topluca yazar; ilk yüklemede her sayfa tek bloktur.
  for (let i = 0; i < entries.length;) {
    const start = entries[i][0];
    const values = [entries[i][1]];
    i++;
    while (i < entries.length && entries[i][0] === start + values.length) {
      values.push(entries[i][1]);
      i++;
    }
    const range = sheet.getRange(start, 1, values.length, JIRA_SYNC.HEADERS.length);
    range.setNumberFormat('@'); // Barkodun başındaki sıfırlar korunur.
    sheet.getRange(start, 3, values.length, 2).setNumberFormat('yyyy-mm-dd hh:mm:ss');
    range.setValues(values);
    sheet.getRange(start, 15, values.length, 2).setWrap(true);
  }
}

/** Yalnız Sheet'te yeni veya son statüye ulaşmamış kayıtların alanlarını alır. */
function htFetchIssueDetails_(cfg, keys, deadline) {
  const result = new Map();
  if (!keys.length) return result;
  const wanted = new Set(keys);
  const seenTokens = new Set();
  let token = null;
  do {
    if (Date.now() >= deadline - 20000) {
      throw new Error('Request detayları için süre doldu; mevcut sayfa sonraki çalışmada yeniden denenecek.');
    }
    const body = {
      jql: 'project = ' + htJqlString_(cfg.project) + ' AND key in (' +
        keys.map(htJqlString_).join(', ') + ') ORDER BY key ASC',
      fields: ['summary', cfg.createdField, 'resolutiondate', 'status', 'reporter',
        'assignee', JIRA_SYNC.PRICE_FIELD].concat(JIRA_SYNC.CUSTOM_FIELDS),
      maxResults: JIRA_SYNC.PAGE_SIZE
    };
    if (token) body.nextPageToken = token;
    const page = htJira_(cfg, body, deadline);
    if (!page || !Array.isArray(page.issues)) {
      throw new Error('Jira detay yanıtında issues dizisi yok; mevcut sayfa korunuyor.');
    }
    page.issues.forEach(issue => {
      if (!issue || !wanted.has(issue.key) || !issue.fields || result.has(issue.key)) {
        throw new Error('Jira detay yanıtında eksik, beklenmeyen veya yinelenen kayıt var.');
      }
      result.set(issue.key, issue);
    });
    const next = page.nextPageToken || null;
    if ((page.isLast === false && !next) || (next && seenTokens.has(next))) {
      throw new Error('Jira detay sayfalaması tutarsız; mevcut sayfa korunuyor.');
    }
    if (page.isLast === true || !next) break;
    seenTokens.add(next);
    token = next;
  } while (true);
  const missing = keys.filter(key => !result.has(key));
  if (missing.length) {
    throw new Error('Request detayları eksik: ' + missing.slice(0, 5).join(', ') +
      '. Mevcut sayfa sonraki çalışmada yeniden denenecek.');
  }
  return result;
}

/**
 * Tüm erişilebilir yorumları okur. Jira Cloud v3, internal/public ayrımı
 * uygulamadan hesabın görebildiği yorumları döndürür; body ADF biçimindedir.
 * null yalnız süre dolduğunu, '' ise başarıyla okunan sıfır yorumu belirtir.
 */
function htFetchComments_(cfg, key, deadline) {
  if (!key) throw new Error('Yorum okuması için issue key eksik.');
  const comments = [];
  const seen = new Set();
  let startAt = 0;
  let expectedTotal = null;
  let textLength = 0;
  while (true) {
    if (Date.now() >= deadline - 20000) return null;
    let page;
    try {
      page = htJiraRequest_(cfg, '/rest/api/3/issue/' + encodeURIComponent(key) +
        '/comment?startAt=' + startAt + '&maxResults=' + JIRA_SYNC.COMMENT_PAGE_SIZE +
        '&orderBy=created', 'get', null, deadline);
    } catch (err) {
      err.message = key + ' yorumları okunamadı: ' + err.message;
      throw err;
    }
    if (!page || !Array.isArray(page.comments) ||
        !Number.isInteger(page.total) || page.total < 0 || page.startAt !== startAt) {
      throw new Error(key + ': Jira yorum sayfalama yanıtı geçersiz; mevcut satır korunuyor.');
    }
    if (expectedTotal === null) expectedTotal = page.total;
    if (page.total !== expectedTotal) {
      throw new Error(key + ': okuma sırasında yorum sayısı değişti; sonraki çalışmada yeniden denenecek.');
    }
    for (const comment of page.comments) {
      if (!comment || comment.id == null || comment.body == null || seen.has(String(comment.id))) {
        throw new Error(key + ': eksik veya tekrarlanan yorum; mevcut satır korunuyor.');
      }
      seen.add(String(comment.id));
      const author = comment.author && comment.author.displayName || 'Bilinmeyen kullanıcı';
      const body = htFieldText_(comment.body).replace(/\r\n?/g, '\n').trim();
      const line = author + ' : ' + body;
      textLength += line.length + (comments.length ? 1 : 0);
      if (textLength > JIRA_SYNC.MAX_CELL_CHARS) htCommentTooLong_(key);
      comments.push({ created: Date.parse(comment.created) || 0, line: line });
    }
    const next = startAt + page.comments.length;
    if (next > page.total || (!page.comments.length && next < page.total)) {
      throw new Error(key + ': yorum sayfalaması ilerlemiyor veya tutarsız; mevcut satır korunuyor.');
    }
    if (next === page.total) {
      // Eşit tarihlerde endpoint'in sırasını koru (V8 kararlı sıralama).
      comments.sort((a, b) => a.created - b.created);
      const text = comments.map(comment => comment.line).join('\n');
      if (htCell_(text).length > JIRA_SYNC.MAX_CELL_CHARS) htCommentTooLong_(key);
      return text;
    }
    startAt = next; // İstenen 100 yerine gerçekten dönen yorum adediyle ilerle.
  }
}

function htCommentTooLong_(key) {
  throw new Error(key + ': tüm yorumlar tek hücrenin 50.000 karakter sınırını aşıyor. ' +
    'Yorumlar kırpılmadı; mevcut satır korundu. Bu talep için birden fazla hücre ' +
    'veya ayrı bir belge gerekir; çözülene kadar tarama bu talepte durur.');
}

/** Alanları bağımsız doğrular: eksik tarih, geçerli statünün yazılmasını engellemez. */
function htFetchStatuses_(cfg, keys, deadline) {
  const result = new Map();
  if (!keys.length) return result;
  let page;
  if (cfg.statusReadMode === 'jql') {
    page = htSearchStatuses_(cfg, keys, deadline);
  } else {
    page = htJiraPost_(cfg, '/rest/api/3/issue/bulkfetch', {
      issueIdsOrKeys: keys,
      fields: ['key', 'status', 'resolutiondate']
    }, deadline);
    if (page && Array.isArray(page.issues) && page.issues.length === 0) {
      // Aynı çalışmanın sonraki gruplarında boş dönen toplu isteği tekrarlama.
      cfg.statusReadMode = 'jql';
      const bulkErrors = page.issueErrors;
      console.warn('Toplu statü okuması boş döndü; kayıtlar anahtarlarıyla JQL üzerinden aranacak.');
      page = htSearchStatuses_(cfg, keys, deadline);
      if (bulkErrors) page.issueErrors = bulkErrors;
    }
  }
  if (!page || !Array.isArray(page.issues)) {
    throw new Error('Jira statü yanıtında issues dizisi yok; kontrol ilerletilmedi.');
  }
  const requested = new Set(keys);
  const matched = new Set();
  const missingStatus = new Set();
  const missingDate = new Set();
  const invalidDate = new Set();
  let missingKey = 0;
  let unknownKey = 0;
  page.issues.forEach(issue => {
    if (!issue || typeof issue.key !== 'string' || !issue.key) {
      missingKey++;
      return;
    }
    if (!requested.has(issue.key)) {
      unknownKey++;
      return;
    }
    matched.add(issue.key);
    const fetchedStatusFields = issue.fields || {};
    const validFields = {};
    if (fetchedStatusFields.status && typeof fetchedStatusFields.status.name === 'string' &&
        fetchedStatusFields.status.name.trim()) {
      validFields.status = fetchedStatusFields.status;
    } else {
      missingStatus.add(issue.key);
    }
    if (!Object.prototype.hasOwnProperty.call(fetchedStatusFields, 'resolutiondate')) {
      missingDate.add(issue.key);
    } else if (fetchedStatusFields.resolutiondate === null ||
        (typeof fetchedStatusFields.resolutiondate === 'string' &&
         Number.isFinite(Date.parse(fetchedStatusFields.resolutiondate)))) {
      // Yalnız açıkça null dönen tarih temizlenir; eksik/geçersiz tarih korunur.
      validFields.resolutiondate = fetchedStatusFields.resolutiondate;
    } else {
      invalidDate.add(issue.key);
    }
    if (Object.keys(validFields).length) result.set(issue.key, validFields);
  });
  const statusCount = Array.from(result.values()).filter(value => value.status).length;
  const dateCount = Array.from(result.values()).filter(value =>
    Object.prototype.hasOwnProperty.call(value, 'resolutiondate')).length;
  if (statusCount < requested.size || dateCount < requested.size) {
    const details = {
      istenen: requested.size, donen: page.issues.length, eslesen: matched.size,
      statuOkunan: statusCount, tarihOkunan: dateCount,
      anahtarEksik: missingKey, anahtarEslesmeyen: unknownKey,
      statuEksik: missingStatus.size, tarihAlaniEksik: missingDate.size,
      tarihGecersiz: invalidDate.size,
      donmeyenOrnekler: keys.filter(key => !matched.has(key)).slice(0, 3),
      jiraHatalari: Array.isArray(page.issueErrors) ? page.issueErrors.slice(0, 3).map(error => ({
        id: error.id || null,
        mesaj: String(error.errorMessage || '').slice(0, 250)
      })) : []
    };
    console.warn('Jira statü okuma ayrıntısı: ' + JSON.stringify(details));
    console.warn('Okunamayan alanların mevcut hücre değerleri korundu; alınan alanlar güncellenebilir.');
  }
  return result;
}

/** Bilinen anahtarları güncelleme tarihi filtresi olmadan arar; bütün sayfaları okur. */
function htSearchStatuses_(cfg, keys, deadline) {
  const issues = [];
  const seenTokens = new Set();
  let token = null;
  do {
    if (Date.now() >= deadline - 15000) {
      throw new Error('Statü araması için süre doldu; bu grup sonraki çalışmada yeniden denenecek.');
    }
    const body = {
      jql: 'key in (' + keys.map(htJqlString_).join(', ') + ') ORDER BY key ASC',
      fields: ['key', 'status', 'resolutiondate'],
      maxResults: JIRA_SYNC.STATUS_BATCH_SIZE
    };
    if (token) body.nextPageToken = token;
    const page = htJira_(cfg, body, deadline);
    if (!page || !Array.isArray(page.issues)) {
      throw new Error('Jira statü araması yanıtında issues dizisi yok.');
    }
    issues.push(...page.issues);
    const next = page.nextPageToken || null;
    if ((page.isLast === false && !next) || (next && seenTokens.has(next))) {
      throw new Error('Jira statü araması sayfalama yanıtı tutarsız.');
    }
    if (page.isLast === true || !next) break;
    seenTokens.add(next);
    token = next;
  } while (true);
  return { issues: issues };
}

/** Tek bir kaydın okunup okunamadığını gösterir; e-tabloya yazmaz. */
function htProbeIssue_(cfg, key, deadline) {
  try {
    const issue = htJiraRequest_(cfg, '/rest/api/3/issue/' + encodeURIComponent(key) +
      '?fields=status,resolutiondate', 'get', null, deadline);
    const statusName = issue && issue.fields && issue.fields.status && issue.fields.status.name;
    return {
      istenen: key, http: 200, donen: issue && issue.key || null,
      statu: statusName || null,
      sonuc: statusName ? 'Tekil istek kaydı okuyabildi.' : 'Tekil yanıtta statü alanı yok.'
    };
  } catch (err) {
    return {
      istenen: key, http: err.httpStatus || null,
      sonuc: err.httpStatus === 404 ? 'Kayıt bulunamadı veya bu hesap kaydı göremiyor.' : String(err.message).slice(0, 400)
    };
  }
}

/** İlk ve son uygun kayıtla erişimi test eder; tabloyu ve tetikleyicileri değiştirmez. */
function checkJiraAccess() {
  const cfg = htConfig_();
  const sheet = SpreadsheetApp.openById(cfg.spreadsheetId).getSheetByName(cfg.sheetName);
  if (!sheet) throw new Error('Hedef sekme bulunamadı.');
  const rows = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getDisplayValues() : [];
  const skipped = new Set(JIRA_SYNC.STATUS_SKIP_NAMES.map(htStatusKey_));
  const keys = rows.filter(row => row[0].trim() && !skipped.has(htStatusKey_(row[4]))).map(row => row[0].trim());
  if (!keys.length) return console.log('Erişim kontrolü için uygun kayıt yok.');
  const samples = Array.from(new Set([keys[0], keys[keys.length - 1]]));
  const deadline = Date.now() + 60000;
  const results = samples.map(key => htProbeIssue_(cfg, key, deadline));
  console.log('Jira erişim kontrolü: ' + JSON.stringify({ adres: cfg.base, ornekler: results }));
}

/** Statü eşleştirmesinde boşlukları ve Türkçe i/İ harf farklarını normalleştirir. */
function htStatusKey_(value) {
  return String(value == null ? '' : value).trim().normalize('NFC').toUpperCase().replace(/İ/g, 'I');
}

/** E sütunundaki statüye göre yalnız ek kontrol gereken talepleri sırayla kontrol eder. */
function htRefreshStatuses_(cfg, sheet, props, state, deadline) {
  const index = htRowIndex_(sheet);
  const lastRow = sheet.getLastRow();
  let nextRow = Number.isInteger(state.statusNextRow) && state.statusNextRow >= 2
    ? state.statusNextRow : 2;
  if (nextRow > lastRow) nextRow = 2;
  // Ana aktarımla aynı E sütunu kararını kullan; son statüleri Jira'ya sorma.
  const entries = Array.from(index.rows.entries());
  const eligible = entries.filter(entry => !index.finalKeys.has(entry[0]));
  const skipped = entries.length - eligible.length;
  let pending = eligible.filter(entry => entry[1] >= nextRow);
  // Eski imlecin sonrasında uygun kayıt yoksa aynı çalışmada başa dön.
  if (!pending.length && nextRow > 2) {
    nextRow = 2;
    pending = eligible;
  }
  let changed = 0;
  let checked = 0;
  let statusRead = 0;
  let offset = 0;
  while (offset < pending.length && Date.now() < deadline - 20000) {
    const batch = pending.slice(offset, offset + JIRA_SYNC.STATUS_BATCH_SIZE);
    const live = htFetchStatuses_(cfg, batch.map(entry => entry[0]), deadline);
    const start = batch[0][1];
    const end = batch[batch.length - 1][1];
    const existing = sheet.getRange(start, 4, end - start + 1, 2).getValues();
    const writes = [];
    batch.forEach(([key, row]) => {
      const currentStatusFields = live.get(key);
      if (!currentStatusFields) return; // Silinmiş/yetki dışı/eksik kayıtların hücrelerini koru.
      const old = existing[row - start];
      const closed = Object.prototype.hasOwnProperty.call(currentStatusFields, 'resolutiondate')
        ? (currentStatusFields.resolutiondate === null ? '' : new Date(currentStatusFields.resolutiondate))
        : old[0];
      const statusName = currentStatusFields.status ? currentStatusFields.status.name : String(old[1]);
      const status = htCell_(statusName);
      const oldClosed = old[0] instanceof Date ? old[0].getTime() : old[0];
      const newClosed = closed instanceof Date ? closed.getTime() : closed;
      if (oldClosed !== newClosed || String(old[1]) !== statusName) {
        writes.push([row, [closed, status]]);
      }
    });
    // Sadece değişen D:E hücrelerini yaz; bitişik satırları tek istekte birleştir.
    for (let i = 0; i < writes.length;) {
      const row = writes[i][0];
      const values = [writes[i][1]];
      i++;
      while (i < writes.length && writes[i][0] === row + values.length) {
        values.push(writes[i++][1]);
      }
      sheet.getRange(row, 4, values.length, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
      sheet.getRange(row, 5, values.length, 1).setNumberFormat('@');
      sheet.getRange(row, 4, values.length, 2).setValues(values);
    }
    SpreadsheetApp.flush();
    changed += writes.length;
    checked += batch.length;
    statusRead += Array.from(live.values()).filter(value => value.status).length;
    offset += batch.length;
    state.statusNextRow = end + 1;
    state.lastStatusCheckAt = new Date().toISOString();
    state.lastStatusChanged = changed;
    state.lastStatusRead = statusRead;
    htSave_(props, state);
  }
  console.log('Statü kontrolü: ' + skipped + ' kayıt statüsü nedeniyle atlandı; ' +
    checked + ' kayıt sorgulandı, ' + statusRead + ' statü okundu, ' + changed + ' satır güncellendi.');
  if (checked > 0 && statusRead === 0) {
    // Bütün tarama boşsa "başarılı" sayma; örnek kayıtların gerçek HTTP sonucunu göster.
    const sampleKeys = Array.from(new Set([pending[0][0], pending[offset - 1][0]]));
    const probes = [];
    for (const key of sampleKeys) {
      if (Date.now() >= deadline - 15000) break;
      probes.push(htProbeIssue_(cfg, key, deadline));
    }
    console.warn('Jira erişim kontrolü: ' + JSON.stringify({ adres: cfg.base, ornekler: probes }));
    throw new Error('Statü kontrolü başarısız: ' + checked + ' kaydın hiçbirinden statü okunamadı. ' +
      'Jira erişim kontrolü satırına bakın; gerekirse checkJiraAccess() çalıştırın.');
  }
  if (offset === pending.length) {
    state.statusNextRow = 2;
    state.lastStatusFullAt = new Date().toISOString();
    htSave_(props, state);
  }
  console.log('Sonraki statü kontrolü satırı: ' + (state.statusNextRow || nextRow));
}

function htFieldText_(v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(htFieldText_).filter(s => s !== '').join(' | ');
  if (typeof v !== 'object') return String(v);
  if (v.type === 'doc') return htAdfText_(v).trim();
  if (v.value !== undefined && v.value !== null) {
    return htFieldText_(v.value) + (v.child ? ' / ' + htFieldText_(v.child) : '');
  }
  for (const k of ['displayName', 'name', 'label', 'key']) {
    if (v[k] !== undefined && v[k] !== null) return htFieldText_(v[k]);
  }
  if (v.requestType && v.requestType.name) return String(v.requestType.name);
  if (v.type === 'text') return v.text || '';
  if (v.type === 'hardBreak') return '\n';
  if (Array.isArray(v.content)) {
    return htAdfText_(v).trim();
  }
  return JSON.stringify(v);
}

/** Jira zengin metnini hücrede okunabilir düz metne çevirir. */
function htAdfText_(node) {
  if (!node) return '';
  const attrs = node.attrs || {};
  const children = Array.isArray(node.content) ? node.content : [];
  const inner = () => children.map(htAdfText_).join('');
  switch (node.type) {
    case 'text': {
      const text = node.text || '';
      const link = (node.marks || []).find(mark => mark.type === 'link' && mark.attrs && mark.attrs.href);
      return link && link.attrs.href !== text ? text + ' (' + link.attrs.href + ')' : text;
    }
    case 'hardBreak': return '\n';
    case 'mention': return attrs.text || (attrs.id ? '@' + attrs.id : '@kullanıcı');
    case 'emoji': return attrs.text || attrs.shortName || '';
    case 'status': return attrs.text || '';
    case 'date': {
      const date = new Date(Number(attrs.timestamp));
      return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
    }
    case 'inlineCard': return attrs.url || '[Bağlantı]';
    case 'blockCard':
    case 'embedCard': return (attrs.url || '[Bağlantı]') + '\n';
    case 'media':
    case 'mediaInline': return '[Ek: ' + (attrs.alt || attrs.url || attrs.id || 'dosya') + ']';
    case 'rule': return '---\n';
    case 'bulletList':
      return children.map(item => '- ' + htAdfText_(item).trim()).join('\n') + '\n';
    case 'orderedList':
      return children.map((item, i) => ((Number(attrs.order) || 1) + i) + '. ' +
        htAdfText_(item).trim()).join('\n') + '\n';
    case 'tableRow':
      return children.map(cell => htAdfText_(cell).trim()).join(' | ') + '\n';
    case 'paragraph':
    case 'heading':
    case 'codeBlock': return inner() + '\n';
    default: return inner() || node.text || '';
  }
}

function htCell_(value) {
  const text = String(value == null ? '' : value);
  // Jira metni bir e-tablo formülü olarak çalıştırılmamalı.
  return /^[=']/.test(text) ? "'" + text : text;
}

function htJqlString_(value) {
  return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function htSave_(props, state) {
  props.setProperty(JIRA_SYNC.STATE_KEY, JSON.stringify(state));
}

function htJira_(cfg, body, deadline) {
  return htJiraPost_(cfg, '/rest/api/3/search/jql', body, deadline);
}

function htJiraPost_(cfg, path, body, deadline) {
  return htJiraRequest_(cfg, path, 'post', body, deadline);
}

function htJiraRequest_(cfg, path, method, body, deadline) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const options = {
      method: method, contentType: 'application/json',
      headers: {
        Accept: 'application/json',
        Authorization: 'Basic ' + Utilities.base64Encode(cfg.email + ':' + cfg.token)
      },
      muteHttpExceptions: true, followRedirects: false
    };
    if (body !== null) options.payload = JSON.stringify(body);
    const response = UrlFetchApp.fetch(cfg.base + path, options);
    const code = response.getResponseCode();
    const text = response.getContentText();
    if (code === 200) return JSON.parse(text);
    const error = new Error('Jira HTTP ' + code + ': ' + text.slice(0, 800));
    error.httpStatus = code;
    if (code === 401 || code === 403) {
      error.message = 'Jira HTTP ' + code + ': JIRA_EMAIL, token, token süresi, token scope/URL ' +
        'eşleşmesi ve proje/issue okuma izinlerini kontrol edin.';
    }
    if (code === 429 || (code >= 500 && code <= 599)) {
      const headers = response.getAllHeaders();
      const retryKey = Object.keys(headers).find(k => k.toLowerCase() === 'retry-after');
      const raw = retryKey ? String(headers[retryKey]) : '';
      const retryMs = raw ? (/^\d+(\.\d+)?$/.test(raw) ? Number(raw) * 1000 : Date.parse(raw) - Date.now()) : 0;
      const waitMs = Math.max(Number.isFinite(retryMs) ? retryMs : 0,
        1000 * Math.pow(2, attempt) + Math.floor(Math.random() * 1000));
      if (attempt < 3 && waitMs <= 15000 && Date.now() + waitMs < deadline - 30000) {
        Utilities.sleep(waitMs);
        continue;
      }
      error.retryAt = Date.now() + waitMs;
    }
    throw error;
  }
}
