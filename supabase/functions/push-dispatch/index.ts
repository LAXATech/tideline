import {
  adminClient,
  constantTimeEqual,
  deliverEvent,
  enqueueDueTripReminders,
} from '../_shared/push.ts';

const jsonResponse = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

Deno.serve(async (request) => {
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed' });

  const expectedSecret = Deno.env.get('PUSH_HOOK_SECRET');
  const receivedSecret = request.headers.get('x-tideline-push-secret') || '';
  if (!expectedSecret || !constantTimeEqual(receivedSecret, expectedSecret)) {
    return jsonResponse(401, { error: 'Unauthorized' });
  }

  let body: {
    event_id?: unknown;
    mode?: unknown;
    announcement_key?: unknown;
    title?: unknown;
    body?: unknown;
    target_url?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return jsonResponse(400, { error: 'Invalid request body' });
  }

  try {
    const client = adminClient();
    if (body.mode === 'broadcast_announcement') {
      if (
        typeof body.announcement_key !== 'string' || !body.announcement_key.trim() ||
        typeof body.title !== 'string' || !body.title.trim() ||
        typeof body.body !== 'string' || !body.body.trim()
      ) {
        return jsonResponse(400, { error: 'announcement_key, title, and body are required' });
      }
      const targetUrl = typeof body.target_url === 'string' && body.target_url.startsWith('/')
        ? body.target_url
        : '/';
      const { data: queuedCount, error: broadcastError } = await client.rpc('broadcast_announcement', {
        p_announcement_key: body.announcement_key.trim(),
        p_title: body.title.trim(),
        p_body: body.body.trim(),
        p_target_url: targetUrl,
      });
      if (broadcastError) throw broadcastError;
      return jsonResponse(200, { broadcasted: queuedCount ?? 0 });
    }

    if (body.mode === 'scheduled') {
      await enqueueDueTripReminders(client);
      await client.from('push_delivery_events').delete()
        .not('processed_at', 'is', null)
        .lt('processed_at', new Date(Date.now() - 90 * 24 * 60 * 60_000).toISOString());
      const { data: pending, error } = await client
        .from('push_delivery_events')
        .select('id')
        .is('processed_at', null)
        .order('created_at', { ascending: true })
        .limit(100);
      if (error) throw error;
      for (const event of pending || []) {
        try {
          await deliverEvent(client, event.id);
        } catch {
          console.error('Push event delivery deferred', { eventId: event.id });
        }
      }
      return jsonResponse(200, { queued: pending?.length || 0 });
    }

    if (typeof body.event_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.event_id)) {
      return jsonResponse(400, { error: 'A valid event_id is required' });
    }

    await deliverEvent(client, body.event_id);
    return jsonResponse(200, { accepted: true });
  } catch {
    console.error('Push dispatch failed');
    return jsonResponse(500, { error: 'Push dispatch failed' });
  }
});
