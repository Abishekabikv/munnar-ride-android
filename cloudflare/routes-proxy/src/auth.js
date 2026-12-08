import { createRemoteJWKSet, jwtVerify } from 'jose';

const googleKeys = createRemoteJWKSet(
    new URL(
        'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
    )
);

export async function authenticateRider(request, env) {
    const authorization = request.headers.get('Authorization');

    if (!authorization?.startsWith('Bearer ')) {
        throw new Error('AUTH_REQUIRED');
    }

    const token = authorization.slice(7).trim();

    let payload;

    try {
        const result = await jwtVerify(token, googleKeys, {
            issuer: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`,
            audience: env.FIREBASE_PROJECT_ID,
            algorithms: ['RS256'],
            requiredClaims: ['exp', 'iat', 'sub', 'auth_time']
        });

        payload = result.payload;
    } catch {
        throw new Error('INVALID_FIREBASE_TOKEN');
    }

    const uid = payload.sub;

    if (
        typeof uid !== 'string' ||
        !uid ||
        uid.length > 128 ||
        /[.#$\[\]\/\x00-\x1f\x7f]/.test(uid)
    ) {
        throw new Error('INVALID_RIDER_UID');
    }

    const membershipUrl = new URL(
        `${env.FIREBASE_DB_URL}/groups/` +
        `${encodeURIComponent(env.CREW_GROUP)}/members/` +
        `${encodeURIComponent(uid)}.json`
    );

    membershipUrl.searchParams.set('auth', token);

    const response = await fetch(membershipUrl.toString(), {
        redirect: 'error',
        signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
        throw new Error('CREW_ACCESS_DENIED');
    }

    const role = await response.json();

    if (role !== 'leader' && role !== 'crew') {
        throw new Error('CREW_NOT_APPROVED');
    }

    return { uid, role };
}
