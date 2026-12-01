import type { APIRoute } from 'astro';
import { getInquiryById, updateInquiry } from '../../../lib/inquiries';
import { createDevisFromData } from '../../../lib/devis';
import { sendDevisWhatsApp } from '../../../lib/whatsapp';
import { getEnv } from '../../../lib/env';
import { broadcastToAdmins, broadcastBadgeUpdate } from '../../../lib/sse';
import { logActivity } from '../../../lib/audit';
import { requireAuth } from '../../../lib/auth';

export const POST: APIRoute = async (context) => {
  const { request } = context;

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  const authRedirect = requireAuth(context);
  if (authRedirect) {
    return new Response(JSON.stringify({ error: 'Non autorisé' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = await request.json();
    const { inquiry_id, products, total, delivery_type, note } = body;

    if (!inquiry_id) {
      return new Response(
        JSON.stringify({ error: 'inquiry_id required' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const inquiry = getInquiryById(inquiry_id);
    if (!inquiry) {
      return new Response(
        JSON.stringify({ error: 'Inquiry not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Create devis with edited products from admin
    const devis = createDevisFromData(
      inquiry_id,
      inquiry.client_name,
      inquiry.client_phone,
      products || [],
      total || 0,
      delivery_type || 'avion'
    );

    if (!devis) {
      return new Response(
        JSON.stringify({ error: 'Failed to create devis' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Update inquiry with products, delivery type, and note
    const updatedInquiry = updateInquiry(inquiry_id, {
      products,
      delivery_type,
      notes: note,
      status: 'acceptee', // Mark as accepted (devis sent)
    });
    if (updatedInquiry) {
      broadcastToAdmins('inquiry_updated', updatedInquiry);
      broadcastBadgeUpdate();
      logActivity({ action: 'inquiry.devis_sent', entity_type: 'inquiry', entity_id: inquiry_id, entity_ref: inquiry.client_name });
    }

    // Send WhatsApp notification to client
    const siteUrl = getEnv('PUBLIC_SITE_URL');
    const share_url = `${siteUrl}/commande/d/${devis.devis_number}`;
    await sendDevisWhatsApp(inquiry, devis.devis_number, share_url);

    // Return devis with access token for creating client link
    return new Response(
      JSON.stringify({
        success: true,
        devis_id: devis.id,
        access_token: devis.access_token,
        devis_number: devis.devis_number,
        client_link: `/devis/c/${devis.access_token}`,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (e) {
    console.error('Error in confirm API:', e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : 'Internal server error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
