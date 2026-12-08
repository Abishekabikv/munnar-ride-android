export async function reserveRouteQuota(env, uid, latitude, longitude) {
    const now = Math.floor(Date.now() / 1000);

    // Daily quota resets at midnight IST.
    const day = new Date(
        Date.now() + 330 * 60 * 1000
    ).toISOString().slice(0, 10);

    try {
        const result = await env.DB.prepare(`
            INSERT INTO route_requests
                (rider_uid, request_day, requested_at, latitude, longitude)
            VALUES (?, ?, ?, ?, ?)
        `).bind(uid, day, now, latitude, longitude).run();

        if (!result.success) {
            throw new Error('QUOTA_DATABASE_ERROR');
        }

        return { allowed: true };

    } catch (error) {
        const message = String(error.message || error);

        for (const code of [
            'CREW_DAILY_LIMIT',
            'RIDER_DAILY_LIMIT',
            'REFRESH_TOO_SOON',
            'INSUFFICIENT_MOVEMENT'
        ]) {
            if (message.includes(code)) {
                return {
                    allowed: false,
                    reason: code
                };
            }
        }

        // Fail closed: never call Google if D1 fails.
        throw new Error('QUOTA_DATABASE_ERROR');
    }
}
