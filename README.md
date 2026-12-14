# Ads Analizer

Consulta la **Marketing API de Meta** y muestra las métricas de las campañas **activas**, organizadas en
**portfolio → cuenta publicitaria → campaña → anuncio**. Es código común: no usa IA ni gasta tokens, y no tiene dependencias
(solo Node 22.9 o más nuevo).

## 1. Conseguir el token (una sola vez)

### Opción A — token de usuario (ve todos tus portfolios, dura 60 días)

1. Entrá a <https://developers.facebook.com/tools/explorer/>, elegí una app que tenga la API de Marketing (por ejemplo *escalaboard*),
   agregá los permisos **`ads_read`** y **`business_management`** y tocá **Generate Access Token**. Aceptá y elegí *todos* los negocios y cuentas.
2. Ese token dura ~1 hora. Para extenderlo: <https://developers.facebook.com/tools/debug/accesstoken/>, pegalo, **Depurar**, y abajo
   **Extender token de acceso**. El nuevo token dura 60 días.
3. Pegá el token extendido en `.env`, en `META_ACCESS_TOKEN=`.
4. Cada ~2 meses repetí los pasos (`pnpm verificar` te dice cuántos días le quedan).

### Opción B — Usuario del sistema (no vence, pero es uno por portfolio)

1. Entrá a <https://developers.facebook.com/apps>, **Crear app**, tipo **Empresa (Business)**, y asociala a tu portfolio.
2. En <https://business.facebook.com/settings>, **Usuarios → Usuarios del sistema → Agregar** (rol *Administrador* o *Empleado*).
3. Con el usuario elegido, **Asignar activos → Cuentas publicitarias**: marcá todas las cuentas que quieras ver (con *Ver rendimiento* alcanza).
   Si tenés varios portfolios, repetí la asignación en cada uno (o creá un usuario del sistema por portfolio y usá la opción de
   `META_AD_ACCOUNT_IDS`).
4. **Generar token**: elegí la app, vencimiento **Nunca**, y marcá el permiso **`ads_read`** (también `business_management` si te lo ofrece).
5. Copiá `.env.example` como `.env` y pegá el token en `META_ACCESS_TOKEN=`.

> El token da acceso de lectura a tus cuentas: no lo compartas ni lo subas a ningún repositorio (el `.gitignore` ya excluye `.env`).

Comprobá que anda:

```
pnpm verificar
```

Muestra a nombre de quién es el token, sus permisos y las cuentas a las que llega.

## 2. Uso

### Reporte en la terminal (y CSV/JSON)

```
pnpm reporte                          # período por defecto (last_7d)
pnpm reporte --periodo today
pnpm reporte --periodo yesterday --solo-activos
pnpm reporte --desde 2026-12-01 --hasta 2026-12-06
pnpm reporte --ayuda
```

Cada corrida guarda `reportes/reporte_<fecha>_<periodo>.csv` (se abre bien en Excel en español) y `.json`.

### Dashboard en el navegador

```
pnpm dashboard
```

Abrí <http://localhost:3010>. Tiene selector de período (o rango personalizado), buscador, filas que se expanden por nivel,
orden por cualquier columna, miniaturas de los anuncios y botón para exportar CSV. Solo escucha en tu propia PC.
Reutiliza el último resultado durante `CACHE_MINUTES` minutos; el botón **Actualizar** fuerza una consulta nueva.

**Vistas de columnas**: el selector **Columnas** trae tres vistas de fábrica (Método, Rendimiento, Embudo) y las que armes vos con
**Personalizar columnas** (elegís métricas, las ordenás arrastrando y le ponés nombre). Se guardan en el navegador, y **Exportar CSV** respeta la vista elegida.

**Desglose por día**: con **Desglose → Por día** cada fila (portfolio, cuenta, campaña, anuncio) muestra debajo una fila por fecha.
Hace 2 consultas extra por cuenta (insights diarios), solo mientras el desglose está activo. El CSV agrega esas filas con la columna `fecha`.

**Semáforo** (se prende y apaga con su botón): ROAS y CTR se colorean según umbrales fijos (por defecto ROAS ≥ 2 verde y < 1 rojo,
CTR ≥ 1,5% verde y < 1% rojo). Los costos (coste por resultado, por carrito, CPM, CPC, CPV) y el valor promedio de compra se comparan contra
el nivel de arriba (anuncio vs. campaña, campaña vs. cuenta, cuenta vs. total), con una tolerancia de ±20%. Todo se cambia en **Ajustar umbrales**.

### Rol en el embudo (TOF / BOF)

Cada anuncio lleva una etiqueta según el papel que cumple su **conjunto de anuncios**:

- **TOF (Top of Funnel)**: trae gente nueva. Gasta mucho, tiene CPM bajo, CPA alto, frecuencia diaria baja y muchos carritos que convierten poco (menos del 10%). No le exijas ventas.
- **BOF (Bottom of Funnel)**: cierra la venta. Gasta menos, tiene CPA bajo, CPM y frecuencia más altos y pocos carritos que sí convierten.

Cada conjunto se compara con la mediana de los demás conjuntos de **campañas de ventas** de la misma cuenta, en el mismo período. Se miran el importe gastado, el CPA, el CPM y la frecuencia diaria; los carritos se usan como apoyo, y si no hay "añadir al carrito" se cuentan los pagos iniciados. Cada métrica vota por TOF o por BOF. Con un puntaje de 1,5 o más el conjunto es TOF; con -1,5 o menos es BOF, siempre que tenga alguna compra. En los demás casos queda como **Sin rol claro**.

Si pasás el mouse sobre la etiqueta, ves qué métricas la definieron. El selector **Rol** filtra los anuncios, y la columna "Rol en el embudo" se puede agregar a una vista y se exporta (columna `rol`).
Hace falta que la cuenta tenga al menos 2 conjuntos con 500 impresiones o más. Con poco gasto la etiqueta es orientativa; se vuelve más confiable con períodos más largos (30 días).

### Métricas personalizadas

Las métricas personalizadas se crean desde **Personalizar columnas → + Crear métrica personalizada**. Cada una tiene un nombre, una fórmula y un formato (moneda, número entero, decimal o porcentaje).
La fórmula usa las métricas entre corchetes con `+ - * /` y paréntesis, por ejemplo `[Valor de conversión de compras] - [Importe gastado]` o `[Compras] / [Pagos iniciados] * 100`.
Se calculan en todos los niveles, también en el desglose por día y en los totales, y se pueden ordenar. Si la vista las incluye, se exportan a Google Sheets y al CSV.
Si una fórmula divide por cero o le falta un dato, la celda queda en "—". Las métricas se guardan en el navegador (`localStorage`).

### Exportar a Google Sheets

El botón **Exportar a Google Sheets** crea una pestaña nueva en tu planilla con lo que estás viendo (período, cuentas, vista
de columnas y desglose). Los números llegan como números, con formato. Se configura una sola vez:

1. Creá (o abrí) la planilla donde querés los reportes → **Extensiones → Apps Script**.
2. Borrá lo que haya, pegá el contenido de `apps-script/Code.gs` y guardá.
3. **Implementar → Nueva implementación** → tipo **Aplicación web**. *Ejecutar como*: **Yo**. *Quién tiene acceso*: **Cualquier usuario**.
   Autorizá los permisos que pide Google (es tu propio script).
4. Copiá la **URL de la aplicación web** (termina en `/exec`) en `GOOGLE_SHEETS_URL=` del `.env`, poné una clave larga al azar en
   `GOOGLE_SHEETS_SECRET=` y reiniciá `pnpm dashboard`.

La primera exportación guarda la clave en el script (Propiedades del script → `SECRET`); desde ahí rechaza cualquier pedido sin
esa clave, así nadie más puede escribir en tu planilla aunque tenga la URL. Si cambiás la clave del `.env`, borrá esa propiedad
en Apps Script (Configuración del proyecto → Propiedades del script). Si cambiás el código del script, publicalo con
**Implementar → Gestionar implementaciones → ✏️ → Versión nueva** (la URL no cambia). El botón **CSV** sigue descargando el archivo.

Configurado actualmente: planilla **Ads Analizer · Reportes** en tu Drive.

## Qué trae

| Métrica | De dónde sale |
|---|---|
| Gasto, impresiones, alcance, clics en enlace | `spend`, `impressions`, `reach`, `inline_link_clicks` |
| CTR, CPC, CPM, frecuencia, ROAS, CPA, CPL | Se calculan a partir de los totales de cada nivel (no son promedios de promedios) |
| Visitas a la página, carrito, pagos iniciados, compras, valor de compras, leads | `actions` / `action_values` (se prefiere `omni_*` y, si no existe, el evento del píxel) |
| Presupuesto | Diario o total, a nivel campaña (CBO) o suma de los conjuntos con anuncios activos (ABO) |

Criterios:

- **Campañas activas** = `effective_status = ACTIVE` hoy. Aparecen aunque no hayan gastado en el período.
- Los **anuncios** que hoy están pausados pero tuvieron gasto en el período se muestran con `×`, para que la suma de los anuncios dé el total
  de la campaña. `--solo-activos` (o el tilde del dashboard) los oculta.
- El **alcance** no se suma en cuentas y portfolios porque son personas únicas que se repiten entre campañas.
- Si un portfolio tiene cuentas en distintas monedas, los totales se muestran por moneda.
- Si una cuenta falla (por ejemplo, por falta de permisos), se informa el error y el resto del reporte sigue.
- La atribución es la que tiene configurada cada cuenta en Meta.

## Configuración (`.env`)

| Variable | Para qué |
|---|---|
| `META_ACCESS_TOKEN` | Token (obligatorio) |
| `META_API_VERSION` | Versión de la Graph API (por defecto `v27.0`; cuando Meta la retire, subila) |
| `META_AD_ACCOUNT_IDS` | Limitar a ciertas cuentas (`act_123,act_456`) |
| `META_BUSINESS_IDS` | Limitar a ciertos portfolios |
| `DEFAULT_DATE_PRESET` | Período por defecto |
| `CONCURRENCY` | Cuentas consultadas en paralelo (bajalo si Meta devuelve límites de uso) |
| `PORT`, `CACHE_MINUTES` | Dashboard |

Si Meta corta por límite de uso (errores 4, 17, 613, 80000–80014), la app espera y reintenta sola.

## Estructura

```
src/meta-client.js   llamadas a la Graph API: paginación y reintentos
src/metrics.js       normalización de acciones y cálculo de ratios
src/report.js        arma el árbol portfolio > cuenta > campaña > anuncio
src/format.js        tabla de terminal y CSV
src/cli.js           pnpm reporte
src/server.js        pnpm dashboard (http://localhost:3010)
src/verificar.js     pnpm verificar
public/index.html    interfaz del dashboard
```

Por cada cuenta se hacen 4 consultas: campañas activas, anuncios activos, insights por campaña e insights por anuncio.
