import { authenticateRider } from './auth.js';
import { reserveRouteQuota } from './quota.js';
import { getGoogleRoadDistance } from './routes.js';

const corsHeaders = {
    'Access-Control-Allow-Origin': 'https://localhost',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store'
};

function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            ...corsHeaders,
            'Content-Type': 'application/json'
        }
    });
}

export default {
    async scheduled(controller, env, ctx) {
        const today = new Date(
            Date.now() + 330 * 60 * 1000
        ).toISOString().slice(0, 10);

        const cutoff = Math.floor(Date.now() / 1000)
            - 35 * 86400;

        await env.DB.batch([
            env.DB.prepare(`
                UPDATE route_requests
                SET latitude = NULL, longitude = NULL
                WHERE request_day < ?
                  AND (latitude IS NOT NULL
                       OR longitude IS NOT NULL)
            `).bind(today),

            env.DB.prepare(`
                DELETE FROM route_requests
                WHERE requested_at < ?
            `).bind(cutoff)
        ]);

        console.log('Daily quota data cleanup completed.');
    },

    async fetch(request, env) {
        const url = new URL(request.url);

        if (request.method === 'OPTIONS') {
            return new Response(null, {
                status: 204,
                headers: corsHeaders
            });
        }

        if (url.pathname === '/health') {
            return json({
                status: 'online',
                service: 'Munnar Routes Proxy'
            });
        }

        if (url.pathname !== '/base-distance') {
            return json({ error: 'NOT_FOUND' }, 404);
        }

        if (request.method !== 'POST') {
            return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
        }

        let rider;

        try {
            rider = await authenticateRider(request, env);
        } catch {
            return json({ error: 'CREW_ACCESS_DENIED' }, 403);
        }

        let body;

        try {
            body = await request.json();
        } catch {
            return json({ error: 'INVALID_REQUEST' }, 400);
        }

        const latitude = body?.latitude;
        const longitude = body?.longitude;

        if (
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            latitude < -90 ||
            latitude > 90 ||
            longitude < -180 ||
            longitude > 180
        ) {
            return json({ error: 'INVALID_COORDINATES' }, 400);
        }

        if (!env.GOOGLE_ROUTES_API_KEY) {
            return json({ error: 'SERVICE_NOT_CONFIGURED' }, 503);
        }

        try {
            const quota = await reserveRouteQuota(env, rider.uid, latitude, longitude);

            if (!quota.allowed) {
                return json({
                    error: quota.reason,
                    fallback: true
                }, 429);
            }

            const result = await getGoogleRoadDistance(
                env,
                latitude,
                longitude
            );

            return json(result);

        } catch (error) {
            console.warn('Routes request failed:', error.message);

            return json({
                error: 'ROUTING_UNAVAILABLE',
                fallback: true
            }, 503);
        }
    }
};
