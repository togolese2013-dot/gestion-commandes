import { getEnv } from './env';
import type { Order } from './orders';

const MAX_RETRIES = 2;       // 2 retries after the first attempt = 3 total
const RETRY_DELAY_MS = 3000; // 3 seconds between retries

/**
 * Format phone number to E.164 without the leading '+' for WhatsApp Cloud API.
 * e.g. "+22890123456" → "22890123456"
 */
function formatPhone(phone: string): string {
  return phone.replace(/^\+/, '').replace(/\s/g, '');
}

/** Wait helper for retry delays */
function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Send a WhatsApp template message via Meta Cloud API.
 * Retries up to MAX_RETRIES times on failure.
 */
async function sendTemplate(
  to: string,
  templateName: string,
  languageCode: string,
  components: object[]
): Promise<void> {
  const phoneNumberId = getEnv('WHATSAPP_PHONE_NUMBER_ID');
  const token         = getEnv('WHATSAPP_ACCESS_TOKEN');

  if (!phoneNumberId || !token) {
    console.error('[WhatsApp] Variables WHATSAPP_PHONE_NUMBER_ID ou WHATSAPP_ACCESS_TOKEN manquantes');
    return;
  }

  const url     = `https://graph.facebook.com/v19.0/${phoneNumberId}/messages`;
  const payload = {
    messaging_product: 'whatsapp',
    to: formatPhone(to),
    type: 'template',
    template: {
      name: templateName,
      language: { code: languageCode },
      components,
    },
  };

  for (let attempt = 1; attempt <= MAX_RETRIES + 1; attempt++) {
    console.log(`[WhatsApp] Tentative ${attempt}/${MAX_RETRIES + 1} — template "${templateName}" → ${formatPhone(to)}`);

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout
      const res  = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        console.log(`[WhatsApp] ✅ Message envoyé (tentative ${attempt}) — ID: ${(data as any)?.messages?.[0]?.id ?? '?'}`);
        return; // Success — stop retrying
      }

      console.error(`[WhatsApp] ❌ Erreur HTTP ${res.status} (tentative ${attempt}):`, JSON.stringify(data));

    } catch (err) {
      console.error(`[WhatsApp] ❌ Erreur réseau (tentative ${attempt}):`, err);
    }

    // Wait before next attempt (skip wait after last attempt)
    if (attempt <= MAX_RETRIES) {
      console.log(`[WhatsApp] ⏳ Nouvelle tentative dans ${RETRY_DELAY_MS / 1000}s...`);
      await wait(RETRY_DELAY_MS);
    }
  }

  console.error(`[WhatsApp] 🚫 Échec après ${MAX_RETRIES + 1} tentatives — template "${templateName}" → ${formatPhone(to)}`);
}

/**
 * Notify the client that their products have been purchased.
 * Template: produits_payes
 *   Body {{1}} = client_name
 *   Body {{2}} = order_number (affiché)
 *   Body {{3}} = order_number (dans le lien https://togolese.tg/commande/CMD-...)
 */
export async function sendProductsPaidWhatsApp(order: Order): Promise<void> {
  const orderNumber = order.order_number ?? '';
  const siteUrl = getEnv('PUBLIC_TRACKING_SITE_URL') ?? 'https://commandes.togolese.tg';
  const components = [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: order.client_name },
        { type: 'text', text: orderNumber },
        { type: 'text', text: `${siteUrl}/${orderNumber}` },
      ],
    },
  ];

  await sendTemplate(
    order.client_phone,
    'produits_payes1',
    'fr',
    components
  );
}

/**
 * Notify the client that their order is available for pickup.
 * Template: commande_disponible
 *   Body {{1}} = client_name
 *   Body {{2}} = order_number
 *   Body {{3}} = remaining_balance (FCFA)
 *   Body {{4}} = order_url (lien de suivi)
 */
export async function sendOrderReadyWhatsApp(order: Order): Promise<void> {
  const siteUrl = getEnv('PUBLIC_TRACKING_SITE_URL') ?? 'https://commandes.togolese.tg';
  const orderNumber = order.order_number ?? '';
  const remaining = String(Number(order.remaining_balance).toLocaleString('fr-FR'));
  const orderUrl = `${siteUrl}/${orderNumber}`;

  const components = [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: order.client_name },
        { type: 'text', text: orderNumber },
        { type: 'text', text: remaining },
        { type: 'text', text: orderUrl },
      ],
    },
  ];

  await sendTemplate(
    order.client_phone,
    'commande_disponible',
    'fr',
    components
  );
}

/**
 * Notify the client that their inquiry (demande de devis) has been cancelled.
 * Template: commande_annulee (reused — swap to 'demande_annulee' once approved in Meta)
 *   Body {{1}} = client_name
 *   Body {{2}} = inquiry ref (e.g. DEV-0042)
 *   Body {{3}} = reason
 */
export async function sendInquiryCancelledWhatsApp(
  clientName: string,
  clientPhone: string,
  inquiryRef: string,
  reason = ''
): Promise<void> {
  const components = [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: clientName },
        { type: 'text', text: inquiryRef },
        { type: 'text', text: reason || 'Annulation par l\'équipe Togolese' },
      ],
    },
  ];

  await sendTemplate(
    clientPhone,
    'commande_annulee', // TODO: swap to 'demande_annulee' when Meta template approved
    'fr',
    components
  );
}

/**
 * Notify the client that their order has been cancelled.
 * Template: commande_annulee
 *   Body {{1}} = client_name
 *   Body {{2}} = order_number
 *   Body {{3}} = reason (raison de l'annulation)
 */
export async function sendOrderCancelledWhatsApp(order: Order, reason = ''): Promise<void> {
  const orderNumber = order.order_number ?? '';
  const components = [
    {
      type: 'body',
      parameters: [
        { type: 'text', text: order.client_name },
        { type: 'text', text: orderNumber },
        { type: 'text', text: reason || 'Annulation par l\'équipe Togolese' },
      ],
    },
  ];

  await sendTemplate(
    order.client_phone,
    'commande_annulee',
    'fr',
    components
  );
}

/**
 * Notify the admin about a new order.
 * Template: nouvelle_commande
 *   Body {{1}} = client_name
 *   Body {{2}} = order_number
 *   Body {{3}} = products (list of product names and quantities)
 *   Body {{4}} = delivery_type (ECO/EXPRESS)
 *   Body {{5}} = total_amount
 *   Body {{6}} = deposit
 *   Body {{7}} = remaining_balance
 */
export async function sendNewOrderWhatsApp(order: Order): Promise<void> {
  const delivery = order.delivery_type === 'avion' ? 'EXPRESS (4-14 jours)' : 'ECO (30-45 jours)';
  const siteUrl = getEnv('PUBLIC_TRACKING_SITE_URL') ?? 'https://commandes.togolese.tg';
  const productsText = (order.products ?? [])
    .map((p: any) => `${p.name} (${p.condition ?? p.state ?? ''}) x${p.quantity}`)
    .join(', ') || 'N/A';

  await sendTemplate(
    getEnv('OWNER_WHATSAPP_PHONE', '22890226491'),
    'nouvelle_commande',
    'fr',
    [
      { type: 'body', parameters: [
        { type: 'text', text: order.client_name },
        { type: 'text', text: order.order_number ?? '' },
        { type: 'text', text: productsText },
        { type: 'text', text: delivery },
        { type: 'text', text: Number(order.total_amount).toLocaleString('fr-FR') },
        { type: 'text', text: Number(order.deposit).toLocaleString('fr-FR') },
        { type: 'text', text: Number(order.remaining_balance).toLocaleString('fr-FR') },
        { type: 'text', text: `${siteUrl}/${order.order_number}` },
      ] },
    ]
  );
}

/**
 * Notify the admin about a payment received.
 * Template: paiement_recu
 *   Body {{1}} = client_name
 *   Body {{2}} = order_number
 *   Body {{3}} = amount_paid
 *   Body {{4}} = payment_method
 *   Body {{5}} = remaining_balance
 *   Body {{6}} = order_url
 */
export async function sendPaymentWhatsApp(order: Order, amountPaid: number, paymentMethod = ''): Promise<void> {
  const siteUrl = getEnv('PUBLIC_TRACKING_SITE_URL') ?? 'https://commandes.togolese.tg';
  await sendTemplate(
    getEnv('OWNER_WHATSAPP_PHONE', '22890226491'),
    'paiement_recu',
    'fr',
    [
      { type: 'body', parameters: [
        { type: 'text', text: order.client_name },
        { type: 'text', text: order.order_number },
        { type: 'text', text: Number(amountPaid).toLocaleString('fr-FR') },
        { type: 'text', text: paymentMethod || 'Non spécifié' },
        { type: 'text', text: Number(order.remaining_balance).toLocaleString('fr-FR') },
        { type: 'text', text: `${siteUrl}/${order.order_number}` },
      ] },
    ]
  );
}

/**
 * Notify the admin about a new inquiry (demande de devis).
 * Template: nouvelle_demande
 *   Body {{1}} = client_name
 *   Body {{2}} = client_phone
 *   Body {{3}} = product_count (number of products or 1 if not specified)
 *   Body {{4}} = products (list of product names and quantities or description)
 *   Body {{5}} = delivery_type (Express/Economique)
 */
export async function sendNewInquiryWhatsApp(inquiry: any): Promise<void> {
  const delivery = inquiry.delivery_type === 'avion' ? 'Express (avion)' : 'Economique (bateau)';
  const products = (inquiry.products ?? [])
    .map((p: any) => `• ${p.name}${p.quantity > 1 ? ` (x${p.quantity})` : ''}`)
    .join('\n') || inquiry.description || '—';

  await sendTemplate(
    getEnv('OWNER_WHATSAPP_PHONE', '22890226491'),
    'nouvelle_demande',
    'fr',
    [
      { type: 'body', parameters: [
        { type: 'text', text: inquiry.client_name },
        { type: 'text', text: inquiry.client_phone },
        { type: 'text', text: String((inquiry.products ?? []).length || 1) },
        { type: 'text', text: products },
        { type: 'text', text: delivery },
      ] },
    ]
  );
}

/**
 * Notify the client that their quote (devis) has been sent.
 * Template: devis_envoye
 *   Body {{1}} = client_name
 *   Body {{2}} = devis_number
 *   Body {{3}} = share_url
 */
export async function sendDevisWhatsApp(inquiry: any, devisNumber: string, shareUrl: string): Promise<void> {
  await sendTemplate(
    inquiry.client_phone,
    'devis_envoye',
    'fr',
    [
      { type: 'body', parameters: [
        { type: 'text', text: inquiry.client_name },
        { type: 'text', text: devisNumber },
        { type: 'text', text: shareUrl },
      ] },
    ]
  );
}
