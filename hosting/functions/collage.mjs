import {getStore} from '@netlify/blobs';
import {randomUUID, createHash} from 'node:crypto';

export default async function collage(request) {
    const store = getStore({name:'ha-inbox', consistency:'strong'});
    const fingerprint = '66fb822a1fdaa05709ec3fd1d680e17f34b0e2091586187566d9b50c49a60867';
    const url = new URL(request.url);
    const reply = (status, body = null, type = 'application/json') =>
        new Response(body, {status, headers:{'Cache-Control':'no-store','Content-Type':type}});
    if (request.headers.has('origin') && request.headers.get('origin') !== url.origin) return reply(403);
    if (url.searchParams.has('inbox')) {
        const token = request.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
        if (!token || createHash('sha256').update(token).digest('hex') !== fingerprint) return reply(403);
        const key = url.searchParams.get('inbox');
        if (!key && ['POST','DELETE'].includes(request.method)) {
            await store.set('until', request.method === 'POST' ? String(Date.now() + 60000) : '0');
            const {blobs} = await store.list({prefix:'images/'});
            return reply(200, JSON.stringify(blobs.map(item => item.key)));
        }
        if (!/^images\/\d{13}-[a-f0-9-]{36}\.jpg$/.test(key)) return reply(400);
        if (request.method === 'DELETE') {
            await store.delete(key);
            return reply(204);
        }
        if (request.method !== 'GET') return reply(405);
        const data = await store.get(key,{type:'arrayBuffer'});
        return data ? reply(200,data,'image/jpeg') : reply(404);
    }
    const open = Boolean(Number(await store.get('until')) > Date.now());
    if (request.method === 'GET') return reply(200, JSON.stringify({open}));
    if (request.method !== 'POST') return reply(405);
    if (!open) return reply(410);
    if (request.headers.get('content-type') !== 'image/jpeg') return reply(415);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > 3000000) return reply(413);
    if (bytes.length < 32 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255 ||
        bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return reply(415);
    await store.set('images/' + Date.now() + '-' + randomUUID() + '.jpg', bytes.buffer);
    return reply(201);
}
