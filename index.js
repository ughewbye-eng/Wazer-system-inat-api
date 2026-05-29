const express = require('express');
const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { Api } = require('telegram');
const fs = require('fs');

const app = express();
app.use(express.json());

const sessionFile = './session.txt';
let userClient = null;
let isSending = false;
let messageQueue = [];
let targetId = null;

function saveSession(sessionStr) {
    fs.writeFileSync(sessionFile, sessionStr);
}

function loadSession() {
    try {
        if (fs.existsSync(sessionFile)) {
            return fs.readFileSync(sessionFile, 'utf-8');
        }
    } catch(e) {}
    return '';
}

async function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
}

async function createUserClient() {
    const session = new StringSession(loadSession());
    const client = new TelegramClient(session, 2040, 'b18441a1ff607e10a989891a5462e627', {
        connectionRetries: Infinity,
        retryDelay: 1,
        floodSleepThreshold: 0,
        deviceModel: 'iPhone 15 Pro',
        systemVersion: '17.0',
        appVersion: '10.0',
        maxRetries: Infinity
    });
    await client.connect();
    return client;
}

async function getUserClient() {
    if (userClient && userClient.connected) return userClient;
    try {
        if (userClient) await userClient.disconnect();
        userClient = await createUserClient();
        return userClient;
    } catch(e) {
        return null;
    }
}

app.post('/send-code', async (req, res) => {
    const { phone } = req.body;
    if (!phone) return res.json({ ok: false, error: 'phone gerekli' });
    try {
        const client = await getUserClient();
        const result = await client.sendCode({
            apiId: 2040,
            apiHash: 'b18441a1ff607e10a989891a5462e627',
            phoneNumber: phone
        });
        global.phoneCodeHash = result.phoneCodeHash;
        global.phoneNumber = phone;
        res.json({ ok: true, phoneCodeHash: result.phoneCodeHash });
    } catch(e) {
        res.json({ ok: false, error: e.message });
    }
});

app.post('/login', async (req, res) => {
    const { code } = req.body;
    if (!code) return res.json({ ok: false, error: 'code gerekli' });
    try {
        const client = await getUserClient();
        await client.signIn({
            phoneNumber: global.phoneNumber,
            phoneCode: code,
            phoneCodeHash: global.phoneCodeHash
        });
        saveSession(client.session.save());
        
        const me = await client.getMe();
        targetId = me.id;
        
        res.json({ ok: true, message: 'Giris tamam! Sonsuz mesaj gonderme basliyor' });
        
        if (!isSending) {
            startInfiniteSending();
        }
    } catch(e) {
        res.json({ ok: false, error: e.message });
    }
});

app.post('/set-target', async (req, res) => {
    const { target } = req.body;
    if (!target) return res.json({ ok: false, error: 'target gerekli' });
    targetId = target;
    res.json({ ok: true, target: targetId });
});

app.post('/add-message', async (req, res) => {
    const { message } = req.body;
    if (!message) return res.json({ ok: false, error: 'message gerekli' });
    messageQueue.push(message);
    res.json({ ok: true, queueLength: messageQueue.length, message: 'Mesaj kuyruga eklendi, otomatik gonderilecek' });
});

app.get('/queue-status', (req, res) => {
    res.json({ queueLength: messageQueue.length, isSending: isSending, target: targetId });
});

app.post('/stop', (req, res) => {
    isSending = false;
    res.json({ ok: true, message: 'Durduruldu' });
});

app.post('/start', (req, res) => {
    if (!isSending) {
        startInfiniteSending();
        res.json({ ok: true, message: 'Baslatildi' });
    } else {
        res.json({ ok: false, message: 'Zaten calisiyor' });
    }
});

async function sendWithTyping(clientObj, target, message) {
    try {
        await clientObj.invoke(new Api.messages.SetTyping({
            peer: target,
            action: new Api.SendMessageTypingAction()
        }));
        await sleep(Math.random() * 300 + 150);
        await clientObj.sendMessage(target, { message: message });
        return true;
    } catch(e) {
        return false;
    }
}

async function startInfiniteSending() {
    isSending = true;
    
    while (isSending) {
        try {
            const client = await getUserClient();
            const auth = await client.checkAuthorization();
            
            if (!auth) {
                await sleep(5000);
                continue;
            }
            
            if (!targetId) {
                const me = await client.getMe();
                targetId = me.id;
            }
            
            if (messageQueue.length === 0) {
                await sleep(1000);
                continue;
            }
            
            const message = messageQueue.shift();
            await sendWithTyping(client, targetId, message);
            
            await sleep(500);
            
        } catch(e) {
            userClient = null;
            await sleep(3000);
        }
    }
}

app.get('/health', (req, res) => {
    res.json({ ok: true, alive: true, uptime: process.uptime() });
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`API ${PORT} calisiyor - Sonsuz mesaj gonderme sistemi`);
});

async function selfPing() {
    const url = `http://localhost:${PORT}/health`;
    while (true) {
        try {
            const http = require('http');
            http.get(url);
        } catch(e) {}
        await sleep(60000);
    }
}

selfPing();

setInterval(async () => {
    try {
        if (userClient && !userClient.connected) userClient = null;
    } catch(e) {}
}, 15000);

process.on('uncaughtException', () => {});
process.on('unhandledRejection', () => {});