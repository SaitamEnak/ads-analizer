// Catálogo único de métricas numéricas. Lo usan el servidor (métricas, exportes, fórmulas) y el dashboard (se sirve en /catalog.js
// y se inyecta en index.html). Sin dependencias: tiene que funcionar igual en Node y en el navegador.
//
// key = clave interna (no cambiar: la usan vistas y fórmulas guardadas), label = nombre como en el Administrador de anuncios,
// t = formato (money | int | dec | pct | sec | result), g = grupo en los editores, d = decimales al exportar,
// better = para el semáforo relativo: -1 menor es mejor (costos), 1 mayor es mejor (tasas).

export const METRICS = [
  // ---- Rendimiento ----
  { key: 'results', label: 'Resultados', t: 'int', g: 'Rendimiento' },
  { key: 'cost_per_result', label: 'Coste por resultado', t: 'result', g: 'Rendimiento', better: -1 },
  { key: 'spend', label: 'Importe gastado', t: 'money', g: 'Rendimiento' },
  { key: 'impressions', label: 'Impresiones', t: 'int', g: 'Rendimiento' },
  { key: 'reach', label: 'Alcance', t: 'int', g: 'Rendimiento' },
  { key: 'frequency', label: 'Frecuencia', t: 'dec', g: 'Rendimiento' },
  { key: 'cpm', label: 'CPM', t: 'money', g: 'Rendimiento', better: -1 },
  { key: 'cpp', label: 'Coste por cada 1.000 personas alcanzadas', t: 'money', g: 'Rendimiento', better: -1 },

  // ---- Clics ----
  { key: 'clicks', label: 'Clics en el enlace', t: 'int', g: 'Clics' },
  { key: 'ctr', label: 'CTR (porcentaje de clics en el enlace)', t: 'pct', g: 'Clics' },
  { key: 'cpc', label: 'CPC (coste por clic en el enlace)', t: 'money', g: 'Clics', better: -1 },
  { key: 'all_clicks', label: 'Clics (todos)', t: 'int', g: 'Clics' },
  { key: 'ctr_all', label: 'CTR (todos)', t: 'pct', g: 'Clics', better: 1 },
  { key: 'cpc_all', label: 'CPC (todos)', t: 'money', g: 'Clics', better: -1 },
  { key: 'outbound_clicks', label: 'Clics salientes', t: 'int', g: 'Clics' },
  { key: 'outbound_ctr', label: 'CTR saliente', t: 'pct', g: 'Clics', better: 1 },
  { key: 'cost_per_outbound', label: 'Coste por clic saliente', t: 'money', g: 'Clics', better: -1 },
  { key: 'landing_page_views', label: 'Visitas a la página de destino', t: 'int', g: 'Clics' },
  { key: 'cpv', label: 'CPV (coste por visita)', t: 'money', g: 'Clics', better: -1 },
  { key: 'lp_rate', label: 'Tasa de visita (% de clics)', t: 'pct', g: 'Clics', better: 1 },

  // ---- Video ----
  { key: 'video_3s', label: 'Reproducciones de video de 3 segundos', t: 'int', g: 'Video' },
  { key: 'cost_per_3s', label: 'Coste por reproducción de video de 3 segundos', t: 'money', g: 'Video', better: -1 },
  { key: 'video_plays', label: 'Reproducciones de video', t: 'int', g: 'Video' },
  { key: 'video_2s_continuous', label: 'Reproducciones continuas de video de 2 segundos', t: 'int', g: 'Video' },
  { key: 'thruplays', label: 'ThruPlays', t: 'int', g: 'Video' },
  { key: 'cost_per_thruplay', label: 'Coste por ThruPlay', t: 'money', g: 'Video', better: -1 },
  { key: 'video_30s', label: 'Reproducciones de video de 30 segundos', t: 'int', g: 'Video' },
  { key: 'video_p25', label: 'Reproducciones de video hasta el 25%', t: 'int', g: 'Video' },
  { key: 'video_p50', label: 'Reproducciones de video hasta el 50%', t: 'int', g: 'Video' },
  { key: 'video_p75', label: 'Reproducciones de video hasta el 75%', t: 'int', g: 'Video' },
  { key: 'video_p95', label: 'Reproducciones de video hasta el 95%', t: 'int', g: 'Video' },
  { key: 'video_p100', label: 'Reproducciones de video hasta el 100%', t: 'int', g: 'Video' },
  { key: 'video_avg_time', label: 'Tiempo promedio de reproducción del video', t: 'sec', g: 'Video', better: 1 },

  // ---- Interacción ----
  { key: 'post_engagement', label: 'Interacciones con la publicación', t: 'int', g: 'Interacción' },
  { key: 'cost_per_engagement', label: 'Coste por interacción con la publicación', t: 'money', g: 'Interacción', better: -1 },
  { key: 'page_engagement', label: 'Interacción con la página', t: 'int', g: 'Interacción' },
  { key: 'reactions', label: 'Reacciones a la publicación', t: 'int', g: 'Interacción' },
  { key: 'comments', label: 'Comentarios de la publicación', t: 'int', g: 'Interacción' },
  { key: 'shares', label: 'Veces que se compartió la publicación', t: 'int', g: 'Interacción' },
  { key: 'saves', label: 'Veces que se guardó la publicación', t: 'int', g: 'Interacción' },
  { key: 'page_likes', label: 'Me gusta de la página', t: 'int', g: 'Interacción' },
  { key: 'messaging_started', label: 'Conversaciones con mensajes iniciadas', t: 'int', g: 'Interacción' },
  { key: 'cost_per_messaging', label: 'Coste por conversación con mensajes iniciada', t: 'money', g: 'Interacción', better: -1 },

  // ---- Conversiones (embudo de compra) ----
  { key: 'view_content', label: 'Visualizaciones del contenido', t: 'int', g: 'Conversiones' },
  { key: 'cost_per_view_content', label: 'Coste por visualización del contenido', t: 'money', g: 'Conversiones', better: -1 },
  { key: 'add_to_cart', label: 'Artículos añadidos al carrito', t: 'int', g: 'Conversiones' },
  { key: 'cost_per_atc', label: 'Coste por artículo añadido al carrito', t: 'money', g: 'Conversiones', better: -1 },
  { key: 'initiate_checkout', label: 'Pagos iniciados', t: 'int', g: 'Conversiones' },
  { key: 'cost_per_ic', label: 'Coste por pago iniciado', t: 'money', g: 'Conversiones', better: -1 },
  { key: 'add_payment_info', label: 'Información de pago agregada', t: 'int', g: 'Conversiones' },
  { key: 'cost_per_api', label: 'Coste por información de pago agregada', t: 'money', g: 'Conversiones', better: -1 },
  { key: 'purchases', label: 'Compras', t: 'int', g: 'Conversiones' },
  { key: 'cpa', label: 'Coste por compra', t: 'money', g: 'Conversiones', better: -1 },
  { key: 'conv_rate', label: 'Tasa de conversión (% de visitas)', t: 'pct', g: 'Conversiones', better: 1 },
  { key: 'checkout_rate', label: 'Tasa de cierre (% de pagos iniciados)', t: 'pct', g: 'Conversiones', better: 1 },
  { key: 'revenue', label: 'Valor de conversión de compras', t: 'money', g: 'Conversiones' },
  { key: 'roas', label: 'ROAS', t: 'dec', g: 'Conversiones' },
  { key: 'aov', label: 'Valor de conversión de compras promedio', t: 'money', g: 'Conversiones', better: 1 },
  { key: 'atc_value', label: 'Valor de artículos añadidos al carrito', t: 'money', g: 'Conversiones' },
  { key: 'ic_value', label: 'Valor de pagos iniciados', t: 'money', g: 'Conversiones' },

  // ---- Otras conversiones ----
  { key: 'leads', label: 'Leads', t: 'int', g: 'Otras conversiones' },
  { key: 'cpl', label: 'Coste por lead', t: 'money', g: 'Otras conversiones', better: -1 },
  { key: 'registrations', label: 'Registros completados', t: 'int', g: 'Otras conversiones' },
  { key: 'cost_per_registration', label: 'Coste por registro completado', t: 'money', g: 'Otras conversiones', better: -1 },
  { key: 'contacts', label: 'Contactos', t: 'int', g: 'Otras conversiones' },
  { key: 'subscriptions', label: 'Suscripciones', t: 'int', g: 'Otras conversiones' },
  { key: 'searches', label: 'Búsquedas', t: 'int', g: 'Otras conversiones' },
  { key: 'add_to_wishlist', label: 'Artículos añadidos a la lista de deseos', t: 'int', g: 'Otras conversiones' },
  { key: 'app_installs', label: 'Instalaciones de la app', t: 'int', g: 'Otras conversiones' },
].map((m) => ({ ...m, d: m.t === 'int' ? 0 : 2 }));

export const METRIC_KEYS = METRICS.map((m) => m.key);
