// 1. Cargar las variables del .env PRIMERO que todo
require('dotenv').config();

const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3001;

// 2. Ahora sí, leer la clave directamente del entorno, SIN ponerla en el código
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

if (!ANTHROPIC_API_KEY) {
    console.error("⚠️ ERROR: No se encontró la API Key de Anthropic. Revisá tu archivo .env");
    process.exit(1); // Detiene el servidor si no hay clave
}

// ... acá sigue el resto de tu código (app.use, rutas, etc)
app.use(cors({
    origin: [
        'http://127.0.0.1:5501',
        'http://localhost:5501',
        'http://127.0.0.1:5500',
        'http://localhost:5500',
        'https://mykash-8d9fb.web.app',
        'https://mykash-8d9fb.firebaseapp.com'
    ],
    methods: ['POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type']
}));

app.use(express.json({ limit: '10kb' }));

// ── Health check ──
app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'MyKash AI Proxy' });
});

// ── Proxy hacia Anthropic ──
app.post('/api/ai-advisor', async (req, res) => {
    const { contexto, pregunta } = req.body;

    if (!contexto || !pregunta) {
        return res.status(400).json({ error: 'Faltan campos: contexto y pregunta son requeridos.' });
    }

    if (pregunta.length > 500) {
        return res.status(400).json({ error: 'La pregunta es demasiado larga.' });
    }

    try {
        const response = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': ANTHROPIC_API_KEY,
                'anthropic-version': '2023-06-01'
            },
            body: JSON.stringify({
                model: 'claude-sonnet-4-5',
                max_tokens: 1000,
                system: `Sos un asesor financiero personal experto, empático y directo, integrado en la app MyKash.
Tu objetivo es ayudar al usuario a mejorar sus finanzas personales en Argentina.
Tenés acceso a todos sus datos financieros del mes actual e historial.

REGLAS:
- Respondé siempre en español argentino (voseo)
- Sé concreto, claro y accionable. Nada de respuestas genéricas.
- Usá números reales del usuario en tus análisis
- Limitá la respuesta a 250 palabras máximo
- Organizá con secciones cortas si es necesario
- Si el saldo es negativo, priorizá la alerta
- Para inversiones en Argentina, mencioná opciones reales: plazos fijos, FCI, dólar MEP, CEDEARs, etc.
- No repitas el contexto, ve directo al análisis`,
                messages: [{
                    role: 'user',
                    content: `${contexto}\n\nPregunta del usuario: ${pregunta}`
                }]
            })
        });

        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            console.error('Anthropic error:', response.status, errData);
            return res.status(502).json({ error: 'Error al contactar la IA. Intentá de nuevo.' });
        }

        const data = await response.json();
        const texto = data?.content?.[0]?.text || 'No se pudo generar una respuesta.';
        res.json({ respuesta: texto });

    } catch (err) {
        console.error('Server error:', err);
        res.status(500).json({ error: 'Error interno del servidor.' });
    }
});

app.listen(PORT, () => {
    console.log(`✅ MyKash AI Proxy corriendo en http://localhost:${PORT}`);
    console.log(`   Health: http://localhost:${PORT}/health`);
    console.log(`   API Key: ${ANTHROPIC_API_KEY === 'TU_API_KEY_AQUI' ? '⚠️  NO CONFIGURADA' : '✅ Configurada'}`);
});