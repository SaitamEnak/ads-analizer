// Ads Analizer -> Google Sheets. Implementar como Aplicacion web (Ejecutar como: Yo, Acceso: Cualquier usuario).
// La clave se guarda sola en la primera exportacion del dashboard; despues se rechaza todo pedido sin esa clave.
function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    let secret = props.getProperty('SECRET');
    if (!secret) {
      if (!data.secret || String(data.secret).length < 32) return reply({ ok: false, error: 'Falta la clave' });
      props.setProperty('SECRET', data.secret);
      secret = data.secret;
    }
    if (data.secret !== secret) return reply({ ok: false, error: 'Clave incorrecta' });

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.insertSheet(uniqueName(ss, data.title), 0);
    const width = data.header.length;
    sheet.getRange(2, 1, 1, width).setValues([data.header]).setFontWeight('bold').setBackground('#f0f2f5').setWrap(true).setVerticalAlignment('top');
    if (data.rows.length) {
      const body = sheet.getRange(3, 1, data.rows.length, width);
      body.setNumberFormats(data.rows.map(function () { return data.formats; }));
      body.setValues(data.rows);
      const nivel = data.header.indexOf('nivel');
      data.rows.forEach(function (r, i) {
        if (r[nivel] === 'portfolio') sheet.getRange(i + 3, 1, 1, width).setBackground('#f2f6fd').setFontWeight('bold');
        else if (r[nivel] === 'cuenta') sheet.getRange(i + 3, 1, 1, width).setBackground('#fafbfc').setFontWeight('bold');
      });
    }
    sheet.setFrozenRows(2);
    sheet.setRowHeight(2, 48);
    sheet.autoResizeColumns(1, width);
    // Ancho mínimo para que los encabezados de métricas no queden partidos letra por letra.
    for (let c = 1; c <= width; c++) if (sheet.getColumnWidth(c) < 105) sheet.setColumnWidth(c, 105);
    // La descripción va después del autoajuste, para que no ensanche la columna A.
    sheet.getRange(1, 1).setValue(data.info).setFontColor('#65676b').setFontStyle('italic');
    sheet.getRange(2, 1, Math.max(data.rows.length, 1) + 1, width).createFilter();
    return reply({ ok: true, sheet: sheet.getName(), url: ss.getUrl() + '#gid=' + sheet.getSheetId() });
  } catch (err) {
    return reply({ ok: false, error: String((err && err.message) || err) });
  }
}

function uniqueName(ss, base) {
  const clean = String(base).replace(/[\[\]\*\?\/\\:]/g, '-').slice(0, 90);
  let name = clean;
  let n = 2;
  while (ss.getSheetByName(name)) name = clean + ' (' + n++ + ')';
  return name;
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
