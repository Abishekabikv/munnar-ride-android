export async function getGoogleRoadDistance(env, latitude, longitude) {
    if (!env.GOOGLE_ROUTES_API_KEY) {
        throw new Error('GOOGLE_API_KEY_MISSING');
    }

    const response = await fetch(
        'https://routes.googleapis.com/directions/v2:computeRoutes',
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Goog-Api-Key': env.GOOGLE_ROUTES_API_KEY,
                'X-Goog-FieldMask': 'routes.distanceMeters'
            },
            body: JSON.stringify({
                origin: {
                    location: {
                        latLng: {
                            latitude,
                            longitude
                        }
                    }
                },
                destination: {
                    location: {
                        latLng: {
                            latitude: Number(env.BASE_LAT),
                            longitude: Number(env.BASE_LON)
                        }
                    }
                },
                travelMode: 'TWO_WHEELER',
                routingPreference: 'TRAFFIC_AWARE',
                computeAlternativeRoutes: false,
                units: 'METRIC'
            }),
            redirect: 'error',
            signal: AbortSignal.timeout(15000)
        }
    );

    if (!response.ok) {
        console.warn('Google Routes HTTP status:', response.status);
        throw new Error('GOOGLE_ROUTES_FAILED');
    }

    const data = await response.json();
    const distanceMeters = data.routes?.[0]?.distanceMeters;

    if (!Number.isFinite(distanceMeters) || distanceMeters < 0) {
        throw new Error('NO_VALID_ROUTE');
    }

    return {
        distanceMeters,
        distanceKm: distanceMeters / 1000,
        provider: 'google',
        travelMode: 'TWO_WHEELER',
        updatedAt: Date.now()
    };
}
