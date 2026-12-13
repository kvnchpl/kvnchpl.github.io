const endpoint = '/.netlify/functions/collage';
const [form, file, preview, pick, send, message, again] =
    ['form','file','preview','pick','send','message','again'].map(id => document.getElementById(id));
let jpeg;
function reset() {
    file.value = '';
    jpeg = null;
    preview.removeAttribute('src');
    send.hidden = preview.hidden = again.hidden = true;
    form.hidden = false;
    pick.textContent = '+ CHOOSE AN IMAGE';
    message.textContent = '';
}
async function check() {
    try {
        const response = await fetch(endpoint, {cache:'no-store', signal:AbortSignal.timeout(8000)});
        if (!response.ok) throw Error();
        if ((await response.json()).open) {
            pick.disabled = false;
            message.textContent = '';
            return;
        }
        message.textContent = 'submissions are closed.';
    } catch {
        message.textContent = 'couldn’t reach the inbox. checking again shortly.';
    }
    setTimeout(check, 10000);
}
check();
pick.onclick = () => file.click();
again.onclick = () => { reset(); pick.focus(); };
file.onchange = async () => {
    const image = file.files[0];
    if (!image) return;
    reset();
    pick.disabled = true;
    message.textContent = 'preparing image…';
    const url = URL.createObjectURL(image);
    try {
        if (image.size > 32 * 1024 ** 2) throw Error();
        const source = new Image();
        source.src = url;
        await source.decode();
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 2048 / Math.max(source.width, source.height));
        canvas.width = Math.max(1, Math.round(source.width * scale));
        canvas.height = Math.max(1, Math.round(source.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'white';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(source,0,0,canvas.width,canvas.height);
        for (const quality of [.9,.75,.55]) {
            jpeg = await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',quality));
            if (jpeg.size <= 3000000) break;
        }
        if (jpeg.size > 3000000) throw Error();
        preview.src = canvas.toDataURL('image/jpeg', .65);
        send.hidden = preview.hidden = false;
        pick.textContent = 'CHOOSE A DIFFERENT IMAGE';
        message.textContent = '';
    } catch {
        message.textContent = 'couldn’t read that image. try a screenshot or a smaller jpeg.';
    } finally {
        URL.revokeObjectURL(url);
        pick.disabled = false;
    }
};
send.onclick = async () => {
    pick.disabled = send.disabled = true;
    message.textContent = 'sending…';
    try {
        const result = await fetch(endpoint, {method:'POST', body:jpeg, signal:AbortSignal.timeout(30000)});
        if (result.status === 410) {
            message.textContent = 'submissions are closed. your image wasn’t sent.';
            return;
        }
        if (result.status !== 201) throw Error();
        reset();
        form.hidden = true;
        again.hidden = false;
        message.textContent = 'thank you. i will see what i can do.';
        again.focus();
    } catch {
        message.textContent = 'couldn’t confirm delivery. check your connection and try again.';
    } finally {
        pick.disabled = send.disabled = false;
    }
};
