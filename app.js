// --- REGISTRO DEL SERVICE WORKER + AUTO-UPDATE ---
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
        console.log("Service Worker registrado con éxito");

        // Buscar actualizaciones cada vez que la app gana foco
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') reg.update();
        });

        // Cuando hay una nueva versión esperando
        reg.addEventListener('updatefound', () => {
            const nuevoSW = reg.installing;
            if (!nuevoSW) return;
            nuevoSW.addEventListener('statechange', () => {
                if (nuevoSW.state === 'installed' && navigator.serviceWorker.controller) {
                    mostrarToastActualizacion(nuevoSW);
                }
            });
        });
    });

    // Recargar cuando el SW nuevo toma control
    let recargandoYa = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (recargandoYa) return;
        recargandoYa = true;
        window.location.reload();
    });
}

function mostrarToastActualizacion(nuevoSW) {
    const toast = document.createElement('div');
    toast.id = 'update-toast';
    toast.innerHTML = `
        <div style="background:#4F46E5; color:white; padding:0.85rem 1rem; border-radius:12px;
                    box-shadow:0 8px 24px rgba(0,0,0,0.2); display:flex; align-items:center; gap:0.75rem;
                    font-size:0.85rem; max-width:320px;">
            <span style="font-size:1.3rem;">✨</span>
            <div style="flex:1;">
                <strong>Nueva versión disponible</strong><br>
                <span style="font-size:0.78rem; opacity:0.9;">Tocá para actualizar</span>
            </div>
            <button id="toast-update-btn" style="background:white; color:#4F46E5; border:none;
                    padding:0.4rem 0.85rem; border-radius:8px; font-weight:700; font-size:0.8rem; cursor:pointer;">
                Actualizar
            </button>
        </div>
    `;
    toast.style.cssText = 'position:fixed; bottom:1rem; left:1rem; right:1rem; z-index:10000; animation:slideUp 0.4s ease;';
    document.body.appendChild(toast);

    document.getElementById('toast-update-btn').addEventListener('click', () => {
        nuevoSW.postMessage({ type: 'SKIP_WAITING' });
        // El controllerchange listener arriba va a recargar la página
    });
}

// --- 1. IMPORTACIONES DE FIREBASE ---
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc, getDocFromServer } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";

// --- TU CONFIGURACIÓN DE FIREBASE ---
const firebaseConfig = {
  apiKey: "AIzaSyDfv2QtxqWiyRpKiZ4HQTfW8mBIdY3rWPY",
  authDomain: "mykash-8d9fb.firebaseapp.com",
  projectId: "mykash-8d9fb",
  storageBucket: "mykash-8d9fb.firebasestorage.app",
  messagingSenderId: "221692537776",
  appId: "1:221692537776:web:96f3d3c60bfbf29cd24475",
  measurementId: "G-6MQQTT6ZEG"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();

// --- 2. ESTADO DE LA APP ---
function obtenerMesActual() {
    const fecha = new Date();
    const año = fecha.getFullYear();
    const mes = String(fecha.getMonth() + 1).padStart(2, '0');
    return `${año}-${mes}`;
}

let cargandoDatos = false; // Bloquea guardados mientras se cargan datos
let uidEnCarga = null;     // UID que se está cargando — si cambia, abortar
let appData = {
    mesActual: obtenerMesActual(),
    ingresoMensual: 0,
    metaAhorro: 0,
    historialFijos: [],
    historial: [],
    ingresosExtras: [],
    creditos: [],
    historialPasado: {}
};
let usuarioActual = null;

// --- 3. CAPTURAMOS LOS ELEMENTOS DEL DOM ---
const loginScreen = document.getElementById('login-screen');
const btnLogin = document.getElementById('btn-login');
const btnLoginTop = document.getElementById('btn-login-top');
const btnLogout = document.getElementById('btn-logout');
const userAvatar = document.getElementById('user-avatar');
const moduleSelector = document.getElementById('module-selector');
const appContainer = document.getElementById('app-container');

const listVariables = document.getElementById('list-variables');
const listFijos = document.getElementById('list-fijos');
const listCredits = document.getElementById('list-credits');
const balanceDisplay = document.querySelector('.balance-card .amount');
const fijosDisplay = document.querySelector('.expense-card.fixed p');
const variablesDisplay = document.querySelector('.expense-card.variable p');

let graficoGastos = null;

// btn-view-history ya no existe en el nuevo layout (está en el sidebar)
const modalHistory = document.getElementById('modal-history');
const btnCloseHistory = document.getElementById('btn-close-history');
const historyContainer = document.getElementById('history-container');

// --- 4. LÓGICA DE BASE DE DATOS Y PANTALLA ---
async function guardarDatos() {
    if (!usuarioActual || !usuarioActual.uid) {
        console.warn('⛔ guardarDatos cancelado — no hay usuario activo');
        return;
    }

    if (cargandoDatos) {
        console.warn('⛔ guardarDatos bloqueado — todavía cargando datos del usuario');
        return;
    }

    const uidActual = usuarioActual.uid;

    try {
        // Solo guardar campos financieros + perfil — nunca datos de otro usuario
        const datosAGuardar = {
            mesActual:       appData.mesActual       || obtenerMesActual(),
            ingresoMensual:  appData.ingresoMensual  || 0,
            metaAhorro:      appData.metaAhorro      || 0,
            historialFijos:  appData.historialFijos  || [],
            historial:       appData.historial       || [],
            ingresosExtras:  appData.ingresosExtras  || [],
            creditos:        appData.creditos        || [],
            historialPasado: appData.historialPasado || {},
            // Perfil del usuario
            nombre:          usuarioActual.displayName || '',
            email:           usuarioActual.email       || '',
            fotoURL:         usuarioActual.photoURL    || '',
            ultimaActividad: new Date().toISOString()
        };

        // Verificar que el usuario no cambió mientras guardábamos
        if (!usuarioActual || usuarioActual.uid !== uidActual) {
            console.warn('⛔ Usuario cambió durante el guardado — cancelado');
            return;
        }

        await setDoc(doc(db, "usuarios", uidActual), datosAGuardar);
        console.log(`☁️ Guardado OK — UID: ${uidActual} | Ingreso: ${datosAGuardar.ingresoMensual}`);

    } catch (error) {
        console.error("Error al guardar:", error);
        alert("Hubo un problema al sincronizar. Revisá tu conexión.");
    }
}

function actualizarPantalla() {
    // Badge del mes
    const mesBadge = document.getElementById('mes-badge');
    if (mesBadge && appData.mesActual) {
        const [y, m] = appData.mesActual.split('-');
        mesBadge.textContent = new Date(y, m - 1).toLocaleString('es-AR', { month: 'long', year: 'numeric' });
    }

    // Aviso de sueldo no configurado
    const incomeWarning = document.getElementById('income-warning');
    if (incomeWarning) {
        if (appData.ingresoMensual === 0 && usuarioActual) {
            incomeWarning.classList.remove('hidden');
            incomeWarning.onclick = () => document.getElementById('modal-income').classList.remove('hidden');
        } else {
            incomeWarning.classList.add('hidden');
        }
    }

    if (!appData.ingresosExtras) appData.ingresosExtras = [];
    const totalExtras = appData.ingresosExtras.reduce((sum, i) => sum + i.monto, 0);
    const totalFijos = appData.historialFijos.reduce((sum, item) => sum + item.monto, 0);
    const totalVariables = appData.historial.reduce((sum, item) => sum + item.monto, 0);
    const saldoCalculado = appData.ingresoMensual + totalExtras - totalFijos - totalVariables;

    balanceDisplay.textContent = `$ ${saldoCalculado.toLocaleString('es-AR')}`;
    fijosDisplay.textContent = `$ ${totalFijos.toLocaleString('es-AR')}`;
    variablesDisplay.textContent = `$ ${totalVariables.toLocaleString('es-AR')}`;

    // Mostrar resumen de ingresos extras en la balance card
    const extraSummary = document.getElementById('extra-income-summary');
    const extraTotal = document.getElementById('extra-income-total');
    if (extraSummary && extraTotal) {
        if (totalExtras > 0) {
            extraSummary.classList.remove('hidden');
            extraTotal.textContent = `$ ${totalExtras.toLocaleString('es-AR')}`;
        } else {
            extraSummary.classList.add('hidden');
        }
    }

    // --- PANEL DE AHORRO ---
    const meta = appData.metaAhorro || 0;
    const ahorroReal = saldoCalculado; 
    
    const savingsStatus = document.getElementById('savings-status');
    const savingsMessage = document.getElementById('savings-message');
    const savingsBar = document.getElementById('savings-bar');
    
    if (savingsStatus && savingsBar && savingsMessage) { 
        savingsStatus.innerText = `$ ${ahorroReal.toLocaleString('es-AR')} / $ ${meta.toLocaleString('es-AR')}`;
        
        let porcentaje = 0;
        if (meta > 0) {
            porcentaje = (ahorroReal / meta) * 100;
            if (porcentaje > 100) porcentaje = 100;
            if (porcentaje < 0) porcentaje = 0;
        }

        savingsBar.style.width = `${porcentaje}%`;

        if (meta === 0) {
            savingsStatus.style.color = 'var(--text-main)';
            savingsBar.style.backgroundColor = '#e5e7eb';
            savingsMessage.innerText = 'Definí una meta para empezar a medir.';
            savingsMessage.style.color = '#6b7280';
        } else if (ahorroReal >= meta) {
            savingsStatus.style.color = '#10b981';
            savingsBar.style.backgroundColor = '#10b981';
            savingsMessage.innerText = '¡Viene excelente! Meta de ahorro a salvo. 🎉';
            savingsMessage.style.color = '#10b981';
        } else if (ahorroReal > 0 && ahorroReal < meta) {
            savingsStatus.style.color = '#f59e0b';
            savingsBar.style.backgroundColor = '#f59e0b';
            savingsMessage.innerText = 'Cuidado, te estás comiendo tu ahorro. ⚠️';
            savingsMessage.style.color = '#f59e0b';
        } else {
            savingsStatus.style.color = '#ef4444';
            savingsBar.style.backgroundColor = '#ef4444';
            savingsMessage.innerText = 'Peligro: Te gastaste el ahorro o estás en negativo. 🚨';
            savingsMessage.style.color = '#ef4444';
        }
    }

    // Actualizar listas
    listFijos.innerHTML = '';
    if (appData.historialFijos.length === 0) {
        listFijos.innerHTML = `<li class="empty-state"><span class="empty-icon">📋</span>No hay gastos fijos cargados.</li>`;
    }
    appData.historialFijos.forEach((gasto, index) => {
        const li = document.createElement('li');
        li.classList.add('transaction');
        li.innerHTML = `
            <div class="transaction-info">
                <span class="category">${gasto.nombre}</span>
                <span class="date">${gasto.cuotasRestantes != null 
                    ? `<span class="cuotas-badge">⏳ ${gasto.cuotasRestantes} cuota${gasto.cuotasRestantes === 1 ? '' : 's'} restante${gasto.cuotasRestantes === 1 ? '' : 's'}</span>` 
                    : 'Gasto Fijo'}</span>
            </div>
            <div class="transaction-right">
                <div class="transaction-amount negative">- $ ${gasto.monto.toLocaleString('es-AR')}</div>
                <button class="btn-delete" data-type="fijo" data-index="${index}">&times;</button>
            </div>
        `;
        listFijos.appendChild(li);
    });

    listVariables.innerHTML = '';
    if (appData.historial.length === 0) {
        listVariables.innerHTML = `<li class="empty-state"><span class="empty-icon">💸</span>No hay movimientos este mes todavía.</li>`;
    } else {
        const primeros5 = appData.historial.slice(0, 5);
        primeros5.forEach((gasto, index) => {
            const li = document.createElement('li');
            li.classList.add('transaction');
            li.innerHTML = `
                <div class="transaction-info">
                    <span class="category">${gasto.categoria}</span>
                    ${gasto.descripcion ? `<span class="desc">${gasto.descripcion}</span>` : ''}
                    <span class="date">${gasto.fecha}</span>
                </div>
                <div class="transaction-right">
                    <div class="transaction-amount negative">- $ ${gasto.monto.toLocaleString('es-AR')}</div>
                    <button class="btn-delete" data-type="variable" data-index="${index}">&times;</button>
                </div>
            `;
            listVariables.appendChild(li);
        });

        if (appData.historial.length > 5) {
            const verMasLi = document.createElement('li');
            verMasLi.style.cssText = 'padding: 0;';
            verMasLi.innerHTML = `
                <button id="btn-ver-mas-gastos" class="btn-ver-mas">
                    Ver todos los movimientos (${appData.historial.length}) →
                </button>
            `;
            listVariables.appendChild(verMasLi);

            document.getElementById('btn-ver-mas-gastos').addEventListener('click', abrirTodosMovimientos);
        }
    }

    // --- PANEL DE CRÉDITOS ---
    if (!appData.creditos) appData.creditos = [];
    const totalCuotas = appData.creditos.reduce((sum, c) => sum + c.montoCuota, 0);
    const totalDeuda = appData.creditos.reduce((sum, c) => sum + (c.montoCuota * c.cuotasRestantes), 0);

    const creditsTotal = document.getElementById('credits-total');
    const creditsDeuda = document.getElementById('credits-deuda');
    if (creditsTotal) creditsTotal.textContent = `$ ${totalCuotas.toLocaleString('es-AR')}`;
    if (creditsDeuda) creditsDeuda.textContent = `$ ${totalDeuda.toLocaleString('es-AR')}`;

    if (listCredits) {
        listCredits.innerHTML = '';
        if (appData.creditos.length === 0) {
            listCredits.innerHTML = `<li class="empty-state"><span class="empty-icon">💳</span>No hay créditos cargados.</li>`;
        }
        appData.creditos.forEach((credito, index) => {
            const li = document.createElement('li');
            li.classList.add('transaction');
            const vencTxt = credito.vencimiento ? `Vence día ${credito.vencimiento}` : '';
            li.innerHTML = `
                <div class="transaction-info">
                    <span class="category">${credito.nombre}</span>
                    ${credito.entidad ? `<span class="desc">${credito.entidad}${vencTxt ? ' · ' + vencTxt : ''}</span>` : (vencTxt ? `<span class="desc">${vencTxt}</span>` : '')}
                    <span class="date"><span class="cuotas-badge">⏳ ${credito.cuotasRestantes} cuota${credito.cuotasRestantes === 1 ? '' : 's'} restante${credito.cuotasRestantes === 1 ? '' : 's'}</span></span>
                </div>
                <div class="transaction-right">
                    <div class="transaction-amount" style="color:#7C3AED; font-weight:bold;">- $ ${credito.montoCuota.toLocaleString('es-AR')}</div>
                    <button class="btn-delete" data-type="credito" data-index="${index}">&times;</button>
                </div>
            `;
            listCredits.appendChild(li);
        });
    }

    actualizarGrafico();
}

function actualizarGrafico() {
    const canvas = document.getElementById('expenses-chart');
    if (!canvas) return; 

    const ctx = canvas.getContext('2d');
    let categorias = {};
    
    const totalFijos = appData.historialFijos.reduce((sum, item) => sum + item.monto, 0);
    if (totalFijos > 0) {
        categorias['Gastos Fijos'] = totalFijos;
    }

    const totalCreditos = (appData.creditos || []).reduce((sum, c) => sum + c.montoCuota, 0);
    if (totalCreditos > 0) {
        categorias['Créditos'] = totalCreditos;
    }

    appData.historial.forEach(gasto => {
        if (categorias[gasto.categoria]) {
            categorias[gasto.categoria] += gasto.monto;
        } else {
            categorias[gasto.categoria] = gasto.monto;
        }
    });

    const etiquetas = Object.keys(categorias);
    const montos = Object.values(categorias);

    if (etiquetas.length === 0) {
        etiquetas.push('Sin gastos');
        montos.push(1);
    }

    if (graficoGastos) {
        graficoGastos.destroy();
    }

    graficoGastos = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: etiquetas,
            datasets: [{
                data: montos,
                backgroundColor: ['#4F46E5', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#D1D5DB'],
                borderWidth: 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'right' }
            }
        }
    });
}

// --- 5. LÓGICA DE SESIÓN ---
const iniciarSesionGoogle = async () => {
    try {
        await signInWithPopup(auth, provider);
    } catch (error) {
        console.error("Error al iniciar sesión:", error);
    }
};

if (btnLogin) btnLogin.addEventListener('click', iniciarSesionGoogle);
if (btnLoginTop) btnLoginTop.addEventListener('click', iniciarSesionGoogle);

if (btnLogout) {
    btnLogout.addEventListener('click', async () => {
        // Limpiar todo antes de cerrar sesión
        sessionStorage.clear();
        appData = {
            mesActual: obtenerMesActual(),
            ingresoMensual: 0, metaAhorro: 0,
            historialFijos: [], historial: [],
            ingresosExtras: [], creditos: [],
            historialPasado: {}
        };
        await signOut(auth);
        // Forzar recarga completa para limpiar cualquier estado en memoria
        window.location.reload();
    });
}

onAuthStateChanged(auth, async (user) => {
    // BLOQUEAR todos los guardados mientras procesamos el cambio
    cargandoDatos = true;
    uidEnCarga = user ? user.uid : null;

    // RESET INMEDIATO — nunca mezclar datos entre usuarios
    appData = {
        mesActual: obtenerMesActual(),
        ingresoMensual: 0, metaAhorro: 0,
        historialFijos: [], historial: [],
        ingresosExtras: [], creditos: [],
        historialPasado: {}
    };

    if (user) {
        usuarioActual = user;
        loginScreen.classList.add('hidden');

        const moduloAnterior = sessionStorage.getItem('moduloActual');
        const moduleAvatar = document.getElementById('module-avatar');
        const moduleUserName = document.getElementById('module-user-name');
        if (moduleAvatar) moduleAvatar.textContent = user.displayName ? user.displayName.charAt(0).toUpperCase() : 'U';
        if (moduleUserName) moduleUserName.textContent = user.displayName || user.email;

        if (moduloAnterior === 'personal') {
            if (appContainer) appContainer.classList.remove('hidden');
            if (userAvatar) userAvatar.textContent = user.displayName ? user.displayName.charAt(0).toUpperCase() : 'U';
        } else {
            moduleSelector.classList.remove('hidden');
        }

        try {
            console.log('🔍 UID:', user.uid, '| Email:', user.email);
            // CRÍTICO: forzar lectura del servidor, ignorar caché local de Firebase
            const docSnap = await getDocFromServer(doc(db, "usuarios", user.uid));

            if (docSnap.exists()) {
                const d = docSnap.data();
                // Leer SOLO campos financieros — nunca appData completo de otro usuario
                appData = {
                    mesActual:       d.mesActual       || obtenerMesActual(),
                    ingresoMensual:  d.ingresoMensual  || 0,
                    metaAhorro:      d.metaAhorro      || 0,
                    historialFijos:  d.historialFijos  || [],
                    historial:       d.historial       || [],
                    ingresosExtras:  d.ingresosExtras  || [],
                    creditos:        d.creditos        || [],
                    historialPasado: d.historialPasado || {}
                };
                console.log('✅ Cargado — Ingreso:', appData.ingresoMensual, '| Fijos:', appData.historialFijos.length, '| Variables:', appData.historial.length);

                // Si el documento no tiene nombre/email, actualizarlo automáticamente
                const nombreActual = user.displayName || '';
                const emailActual  = user.email || '';
                if (d.nombre !== nombreActual || d.email !== emailActual) {
                    console.log('📝 Actualizando perfil del usuario en Firestore');
                    cargandoDatos = false; // permitir guardado
                    await guardarDatos();
                    cargandoDatos = true;
                }

                const mesHoy = obtenerMesActual();
                if (!appData.mesActual || appData.mesActual !== mesHoy) {
                    if (appData.mesActual) {
                        if (!appData.historialPasado) appData.historialPasado = {};
                        appData.historialPasado[appData.mesActual] = {
                            ingreso: appData.ingresoMensual,
                            metaAhorro: appData.metaAhorro || 0,
                            gastosVariables: [...appData.historial],
                            gastosFijos: [...appData.historialFijos]
                        };
                    }
                    appData.mesActual = mesHoy;
                    appData.historial = [];
                    appData.metaAhorro = 0;
                    appData.ingresosExtras = [];
                    appData.historialFijos = appData.historialFijos
                        .map(g => g.cuotasRestantes != null ? { ...g, cuotasRestantes: g.cuotasRestantes - 1 } : g)
                        .filter(g => g.cuotasRestantes == null || g.cuotasRestantes > 0);
                    if (appData.creditos) {
                        appData.creditos = appData.creditos
                            .map(c => ({ ...c, cuotasRestantes: c.cuotasRestantes - 1 }))
                            .filter(c => c.cuotasRestantes > 0);
                    }
                    guardarDatos();
                    alert('¡Nuevo mes iniciado! Se cerró el mes anterior. 📅');
                }

            } else {
                console.warn('⚠️ Usuario nuevo');
                await guardarDatos();
            }

            // Verificar que el UID no cambió mientras cargábamos
            if (uidEnCarga !== user.uid) {
                console.warn('⛔ UID cambió durante carga — abortando');
                return;
            }

            cargandoDatos = false; // Liberar bloqueo recién cuando los datos están en memoria

            if (appContainer && !appContainer.classList.contains('hidden')) {
                actualizarPantalla();
            }

        } catch (error) {
            console.error('❌ Error Firebase:', error.code, error.message);
            cargandoDatos = false;
        }

    } else {
        cargandoDatos = false;
        usuarioActual = null;
        sessionStorage.removeItem('moduloActual');
        moduleSelector.classList.add('hidden');
        if (appContainer) appContainer.classList.add('hidden');
        loginScreen.classList.remove('hidden');
        actualizarPantalla();
    }
});

// --- NAVEGACIÓN DE MÓDULOS ---
function mostrarApp() {
    sessionStorage.setItem('moduloActual', 'personal');
    moduleSelector.classList.add('hidden');
    document.getElementById('screen-family')?.classList.add('hidden');
    document.getElementById('screen-business')?.classList.add('hidden');
    if (appContainer) appContainer.classList.remove('hidden');
    if (userAvatar && usuarioActual) {
        userAvatar.textContent = usuarioActual.displayName
            ? usuarioActual.displayName.charAt(0).toUpperCase() : 'U';
    }
    // Llenar info del usuario en el sidebar
    if (usuarioActual) {
        const sbAvatar = document.getElementById('sidebar-user-avatar');
        const sbName = document.getElementById('sidebar-user-name');
        const sbEmail = document.getElementById('sidebar-user-email');
        if (sbAvatar) sbAvatar.textContent = usuarioActual.displayName
            ? usuarioActual.displayName.charAt(0).toUpperCase() : 'U';
        if (sbName) sbName.textContent = usuarioActual.displayName || 'Usuario';
        if (sbEmail) sbEmail.textContent = usuarioActual.email || '';
    }
    actualizarPantalla();
    mostrarBannerIOS();
}

document.getElementById('btn-module-personal')?.addEventListener('click', mostrarApp);

document.getElementById('btn-module-family')?.addEventListener('click', () => {
    moduleSelector.classList.add('hidden');
    document.getElementById('screen-family').classList.remove('hidden');
});

document.getElementById('btn-module-business')?.addEventListener('click', () => {
    moduleSelector.classList.add('hidden');
    document.getElementById('screen-business').classList.remove('hidden');
});

document.getElementById('btn-back-family')?.addEventListener('click', () => {
    document.getElementById('screen-family').classList.add('hidden');
    moduleSelector.classList.remove('hidden');
});

document.getElementById('btn-back-business')?.addEventListener('click', () => {
    document.getElementById('screen-business').classList.add('hidden');
    moduleSelector.classList.remove('hidden');
});

document.getElementById('sidebar-update-app')?.addEventListener('click', async () => {
    cerrarSidebar();
    if (!confirm('¿Buscar la última versión de la app? Esto recargará la pantalla.')) return;
    try {
        // Limpiar caches del Service Worker
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const reg of regs) {
            reg.active?.postMessage({ type: 'CLEAR_CACHE' });
        }
        // También limpiar cachés directamente
        if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map(k => caches.delete(k)));
        }
        // Forzar reload completo
        window.location.reload(true);
    } catch (e) {
        console.error('Error actualizando:', e);
        window.location.reload();
    }
});

document.getElementById('sidebar-back-menu')?.addEventListener('click', () => {
    sessionStorage.removeItem('moduloActual');
    cerrarSidebar();
    if (appContainer) appContainer.classList.add('hidden');
    moduleSelector.classList.remove('hidden');
});

// --- EXPORTAR PDF ---
document.getElementById('sidebar-export-pdf')?.addEventListener('click', () => {
    cerrarSidebar();
    generarYImprimirPDF();
});

function generarYImprimirPDF() {
    const preview = document.getElementById('pdf-preview');
    if (!preview) return;

    const [y, m] = (appData.mesActual || '2026-01').split('-');
    const nombreMes = new Date(y, m - 1).toLocaleString('es-AR', { month: 'long', year: 'numeric' });
    const hoy = new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const usuario = usuarioActual?.displayName || usuarioActual?.email || 'Usuario';

    const totalExtras   = (appData.ingresosExtras || []).reduce((s, i) => s + i.monto, 0);
    const totalFijos    = (appData.historialFijos  || []).reduce((s, i) => s + i.monto, 0);
    const totalVariables= (appData.historial       || []).reduce((s, i) => s + i.monto, 0);
    const totalCreditos = (appData.creditos        || []).reduce((s, c) => s + c.montoCuota, 0);
    const totalIngresos = appData.ingresoMensual + totalExtras;
    const totalGastos   = totalFijos + totalVariables + totalCreditos;
    const saldo         = totalIngresos - totalGastos;
    const meta          = appData.metaAhorro || 0;

    const fmt = (n) => `$ ${n.toLocaleString('es-AR')}`;
    const colorSaldo = saldo >= 0 ? 'green' : 'red';

    // Filas de gastos fijos
    const filasFijos = (appData.historialFijos || []).map(g => `
        <tr>
            <td>${g.nombre}</td>
            <td>${g.cuotasRestantes != null ? `${g.cuotasRestantes} cuotas restantes` : 'Permanente'}</td>
            <td class="amount">${fmt(g.monto)}</td>
        </tr>`).join('') || '<tr><td colspan="3" style="color:#94a3b8;text-align:center;">Sin gastos fijos</td></tr>';

    // Filas de movimientos variables (máx 20)
    const filasVariables = (appData.historial || []).slice(0, 20).map(g => `
        <tr>
            <td>${g.categoria}</td>
            <td>${g.descripcion || '—'}</td>
            <td>${g.fecha}</td>
            <td class="amount">${fmt(g.monto)}</td>
        </tr>`).join('') || '<tr><td colspan="4" style="color:#94a3b8;text-align:center;">Sin movimientos</td></tr>';

    // Filas de ingresos extras
    const filasExtras = (appData.ingresosExtras || []).map(i => `
        <tr>
            <td>${i.descripcion}</td>
            <td>${i.fecha}</td>
            <td class="amount green">${fmt(i.monto)}</td>
        </tr>`).join('');

    // Filas de créditos
    const filasCreditos = (appData.creditos || []).map(c => `
        <tr>
            <td>${c.nombre}</td>
            <td>${c.entidad || '—'}</td>
            <td>${c.cuotasRestantes} cuotas</td>
            <td class="amount">${fmt(c.montoCuota)}</td>
        </tr>`).join('');

    preview.innerHTML = `
        <div class="pdf-header">
            <div>
                <div class="pdf-logo">My<span>Kash</span></div>
                <div style="font-size:0.78rem; color:#94a3b8; margin-top:4px;">Control Financiero Personal</div>
            </div>
            <div class="pdf-meta">
                <div><strong>${usuario}</strong></div>
                <div>Generado: ${hoy}</div>
                <div>Período: ${nombreMes}</div>
            </div>
        </div>

        <div class="pdf-title">Resumen de ${nombreMes}</div>

        <div class="pdf-summary-grid">
            <div class="pdf-summary-card ingreso">
                <div class="pdf-card-label">Ingresos totales</div>
                <div class="pdf-card-value green">${fmt(totalIngresos)}</div>
            </div>
            <div class="pdf-summary-card gasto">
                <div class="pdf-card-label">Gastos totales</div>
                <div class="pdf-card-value red">${fmt(totalGastos)}</div>
            </div>
            <div class="pdf-summary-card saldo">
                <div class="pdf-card-label">Saldo disponible</div>
                <div class="pdf-card-value ${colorSaldo}">${fmt(saldo)}</div>
            </div>
            <div class="pdf-summary-card ingreso">
                <div class="pdf-card-label">Sueldo base</div>
                <div class="pdf-card-value">${fmt(appData.ingresoMensual)}</div>
            </div>
            ${totalExtras > 0 ? `
            <div class="pdf-summary-card ingreso">
                <div class="pdf-card-label">Ingresos adicionales</div>
                <div class="pdf-card-value green">${fmt(totalExtras)}</div>
            </div>` : ''}
            ${meta > 0 ? `
            <div class="pdf-summary-card ahorro">
                <div class="pdf-card-label">Meta de ahorro</div>
                <div class="pdf-card-value ${saldo >= meta ? 'green' : 'red'}">${fmt(meta)}</div>
            </div>` : ''}
        </div>

        <div class="pdf-section-title">Gastos Fijos</div>
        <table class="pdf-table">
            <thead><tr><th>Descripción</th><th>Tipo</th><th style="text-align:right">Monto</th></tr></thead>
            <tbody>${filasFijos}</tbody>
            <tfoot><tr><td colspan="2" style="font-weight:700;padding:0.5rem 0.75rem;">Total Fijos</td><td class="amount">${fmt(totalFijos)}</td></tr></tfoot>
        </table>

        <div class="pdf-section-title">Movimientos Variables</div>
        <table class="pdf-table">
            <thead><tr><th>Categoría</th><th>Descripción</th><th>Fecha</th><th style="text-align:right">Monto</th></tr></thead>
            <tbody>${filasVariables}</tbody>
            <tfoot><tr><td colspan="3" style="font-weight:700;padding:0.5rem 0.75rem;">Total Variables</td><td class="amount">${fmt(totalVariables)}</td></tr></tfoot>
        </table>

        ${filasCreditos ? `
        <div class="pdf-section-title">Créditos y Financiaciones</div>
        <table class="pdf-table">
            <thead><tr><th>Nombre</th><th>Entidad</th><th>Cuotas</th><th style="text-align:right">Cuota mensual</th></tr></thead>
            <tbody>${filasCreditos}</tbody>
            <tfoot><tr><td colspan="3" style="font-weight:700;padding:0.5rem 0.75rem;">Total Créditos</td><td class="amount">${fmt(totalCreditos)}</td></tr></tfoot>
        </table>` : ''}

        ${filasExtras ? `
        <div class="pdf-section-title">Ingresos Adicionales</div>
        <table class="pdf-table">
            <thead><tr><th>Descripción</th><th>Fecha</th><th style="text-align:right">Monto</th></tr></thead>
            <tbody>${filasExtras}</tbody>
            <tfoot><tr><td colspan="2" style="font-weight:700;padding:0.5rem 0.75rem;">Total Extras</td><td class="amount green">${fmt(totalExtras)}</td></tr></tfoot>
        </table>` : ''}

        <div class="pdf-footer">
            MyKash — Desarrollado por The Moment S.A. · themoment.dev@gmail.com · Generado el ${hoy}
        </div>
    `;

    // Pequeño delay para que el DOM se pinte antes de imprimir
    setTimeout(() => window.print(), 150);
}

document.getElementById('btn-logout-module')?.addEventListener('click', async () => {
    sessionStorage.clear();
    appData = {
        mesActual: obtenerMesActual(),
        ingresoMensual: 0, metaAhorro: 0,
        historialFijos: [], historial: [],
        ingresosExtras: [], creditos: [],
        historialPasado: {}
    };
    await signOut(auth);
    window.location.reload();
});

// --- 6. MODALES ---
function setupModal(btnOpenId, btnCancelId, modalId) {
    const btnOpen = document.getElementById(btnOpenId);
    const btnCancel = document.getElementById(btnCancelId);
    const modal = document.getElementById(modalId);

    if (!btnOpen || !btnCancel || !modal) return; 

    btnOpen.addEventListener('click', () => {
        modal.classList.remove('hidden');
        
        if (modalId === 'modal-expense') document.getElementById('date').valueAsDate = new Date();
        if (modalId === 'modal-income') {
            const incomeInput = document.getElementById('income-amount');
            if (incomeInput) incomeInput.value = appData.ingresoMensual > 0 ? appData.ingresoMensual : '';
        }
        if (modalId === 'modal-fixed') renderizarListaFijos(); 
        if (modalId === 'modal-savings') document.getElementById('savings-amount').value = appData.metaAhorro || '';
    });

    btnCancel.addEventListener('click', () => {
        modal.classList.add('hidden');
        // Cerrar cualquier calculadora abierta dentro del modal
        modal.querySelectorAll('.calc-widget').forEach(w => w.classList.add('hidden'));
    });
}

setupModal('btn-add-expense', 'btn-cancel-expense', 'modal-expense');
setupModal('btn-add-fixed', 'btn-cancel-fixed', 'modal-fixed');
setupModal('btn-set-income', 'btn-cancel-income', 'modal-income');
setupModal('btn-add-credit', 'btn-cancel-credit', 'modal-credit');
setupModal('btn-add-extra-income', 'btn-cancel-extra-income', 'modal-extra-income');

// Al abrir modal de ingreso extra: cargar lista y poner fecha de hoy
document.getElementById('btn-add-extra-income').addEventListener('click', () => {
    document.getElementById('extra-income-date').valueAsDate = new Date();
    renderizarListaExtras();
}, true); // capture=true para que corra antes que setupModal cierre el modal

// --- SIDEBAR ---
const sidebar = document.getElementById('sidebar');
const sidebarOverlay = document.getElementById('sidebar-overlay');

function abrirSidebar() {
    sidebar.classList.remove('hidden');
    sidebarOverlay.classList.remove('hidden');
}
function cerrarSidebar() {
    sidebar.classList.add('hidden');
    sidebarOverlay.classList.add('hidden');
}

document.getElementById('btn-menu').addEventListener('click', abrirSidebar);
document.getElementById('btn-close-sidebar').addEventListener('click', cerrarSidebar);
sidebarOverlay.addEventListener('click', cerrarSidebar);

// Sidebar → Meta de Ahorro
document.getElementById('sidebar-savings').addEventListener('click', () => {
    cerrarSidebar();
    document.getElementById('modal-savings').classList.remove('hidden');
    document.getElementById('savings-amount').value = appData.metaAhorro || '';
});

// Cancelar meta de ahorro
document.getElementById('btn-cancel-savings').addEventListener('click', () => {
    document.getElementById('modal-savings').classList.add('hidden');
});

// Sidebar → Meses Anteriores
document.getElementById('sidebar-history').addEventListener('click', () => {
    cerrarSidebar();
    document.getElementById('modal-history').classList.remove('hidden');
    renderizarHistorial();
});

// Cerrar historial
document.getElementById('btn-close-history').addEventListener('click', () => {
    document.getElementById('modal-history').classList.add('hidden');
});

// Sidebar → Créditos
document.getElementById('sidebar-credits').addEventListener('click', () => {
    cerrarSidebar();
    const panel = document.getElementById('credits-panel');
    panel.classList.remove('hidden');
    panel.scrollIntoView({ behavior: 'smooth' });
});

// Cerrar panel créditos
document.getElementById('btn-close-credits').addEventListener('click', () => {
    document.getElementById('credits-panel').classList.add('hidden');
});

// --- MODAL TODOS LOS MOVIMIENTOS ---
function abrirTodosMovimientos() {
    const modal = document.getElementById('modal-all-expenses');
    const lista = document.getElementById('list-all-expenses');
    lista.innerHTML = '';

    if (appData.historial.length === 0) {
        lista.innerHTML = `<li class="empty-state"><span class="empty-icon">💸</span>No hay movimientos este mes.</li>`;
    } else {
        appData.historial.forEach((gasto, index) => {
            const li = document.createElement('li');
            li.classList.add('transaction');
            li.innerHTML = `
                <div class="transaction-info">
                    <span class="category">${gasto.categoria}</span>
                    ${gasto.descripcion ? `<span class="desc">${gasto.descripcion}</span>` : ''}
                    <span class="date">${gasto.fecha}</span>
                </div>
                <div class="transaction-right">
                    <div class="transaction-amount negative">- $ ${gasto.monto.toLocaleString('es-AR')}</div>
                    <button class="btn-delete" data-type="variable" data-index="${index}">&times;</button>
                </div>
            `;
            lista.appendChild(li);
        });
    }
    modal.classList.remove('hidden');
}

document.getElementById('btn-close-all-expenses').addEventListener('click', () => {
    document.getElementById('modal-all-expenses').classList.add('hidden');
});
// --- INGRESOS ADICIONALES ---
function renderizarListaExtras() {
    const lista = document.getElementById('list-extra-income');
    if (!lista) return;
    lista.innerHTML = '';
    if (!appData.ingresosExtras || appData.ingresosExtras.length === 0) {
        lista.innerHTML = `<li class="empty-state"><span class="empty-icon">💼</span>Sin ingresos adicionales este mes.</li>`;
        return;
    }
    appData.ingresosExtras.forEach((item, index) => {
        const li = document.createElement('li');
        li.classList.add('transaction');
        li.innerHTML = `
            <div class="transaction-info">
                <span class="category">${item.descripcion}</span>
                <span class="date">${item.fecha}</span>
            </div>
            <div class="transaction-right">
                <div class="transaction-amount" style="color:#059669; font-weight:bold;">+ $ ${item.monto.toLocaleString('es-AR')}</div>
                <button class="btn-delete" data-type="extra" data-index="${index}">&times;</button>
            </div>
        `;
        lista.appendChild(li);
    });
}

document.getElementById('form-extra-income').addEventListener('submit', (e) => {
    e.preventDefault();
    const descripcion = document.getElementById('extra-income-desc').value.trim();
    const monto = parseFloat(document.getElementById('extra-income-amount').value);
    const fecha = document.getElementById('extra-income-date').value;

    if (!descripcion || isNaN(monto) || monto <= 0) {
        alert('Por favor completá la descripción y un monto válido.');
        return;
    }
    if (!appData.ingresosExtras) appData.ingresosExtras = [];
    appData.ingresosExtras.unshift({ descripcion, monto, fecha });
    guardarDatos();
    actualizarPantalla();
    renderizarListaExtras();
    document.getElementById('extra-income-desc').value = '';
    document.getElementById('extra-income-amount').value = '';
    document.getElementById('extra-income-date').valueAsDate = new Date();
});

document.getElementById('form-savings').addEventListener('submit', (e) => {
    e.preventDefault();
    appData.metaAhorro = parseFloat(document.getElementById('savings-amount').value);
    guardarDatos();
    actualizarPantalla();
    document.getElementById('modal-savings').classList.add('hidden');
});

// Toggle cuotas field
document.getElementById('fixed-temporal').addEventListener('change', (e) => {
    const group = document.getElementById('cuotas-group');
    if (e.target.checked) {
        group.classList.remove('hidden');
        document.getElementById('fixed-cuotas').required = true;
    } else {
        group.classList.add('hidden');
        document.getElementById('fixed-cuotas').required = false;
        document.getElementById('fixed-cuotas').value = '';
    }
});

document.getElementById('form-fixed').addEventListener('submit', (e) => {
    e.preventDefault();
    const nombre = document.getElementById('fixed-name').value.trim();
    const monto = parseFloat(document.getElementById('fixed-amount').value);
    const esTemporal = document.getElementById('fixed-temporal').checked;
    const cuotas = esTemporal ? parseInt(document.getElementById('fixed-cuotas').value) : null;

    if (!nombre || isNaN(monto) || monto <= 0) {
        alert('Por favor completá el nombre y un monto válido.');
        return;
    }
    if (esTemporal && (!cuotas || cuotas < 1)) {
        alert('Por favor ingresá la cantidad de cuotas.');
        return;
    }

    const nuevoFijo = { nombre, monto };
    if (esTemporal) {
        nuevoFijo.cuotasRestantes = cuotas;
        nuevoFijo.cuotasOriginales = cuotas;
    }

    appData.historialFijos.push(nuevoFijo);
    guardarDatos();
    actualizarPantalla();
    renderizarListaFijos();
    e.target.reset();
    document.getElementById('fixed-amount').value = '';
    document.getElementById('cuotas-group').classList.add('hidden');
});

document.getElementById('form-credit').addEventListener('submit', (e) => {
    e.preventDefault();
    const nombre = document.getElementById('credit-name').value.trim();
    const entidad = document.getElementById('credit-entity').value.trim();
    const montoCuota = parseFloat(document.getElementById('credit-amount').value);
    const cuotasRestantes = parseInt(document.getElementById('credit-cuotas').value);
    const vencimiento = document.getElementById('credit-vencimiento').value
        ? parseInt(document.getElementById('credit-vencimiento').value) : null;

    if (!nombre || isNaN(montoCuota) || montoCuota <= 0) {
        alert('Por favor completá el nombre y un monto válido.');
        return;
    }
    if (!cuotasRestantes || cuotasRestantes < 1) {
        alert('Por favor ingresá la cantidad de cuotas restantes.');
        return;
    }

    if (!appData.creditos) appData.creditos = [];
    appData.creditos.push({
        nombre,
        entidad,
        montoCuota,
        cuotasRestantes,
        cuotasOriginales: cuotasRestantes,
        vencimiento
    });

    guardarDatos();
    actualizarPantalla();
    const modalCred = document.getElementById('modal-credit');
    modalCred.classList.add('hidden');
    modalCred.querySelectorAll('.calc-widget').forEach(w => w.classList.add('hidden'));
    e.target.reset();
    document.getElementById('credit-amount').value = '';
});

document.getElementById('form-expense').addEventListener('submit', (e) => {
    e.preventDefault();
    const monto = parseFloat(document.getElementById('amount').value);
    const catSelect = document.getElementById('category');
    const categoria = catSelect.options[catSelect.selectedIndex].text;
    const descripcion = document.getElementById('expense-desc').value.trim();
    const fecha = document.getElementById('date').value;

    if (isNaN(monto) || monto <= 0) {
        alert('Por favor ingresá un monto válido.');
        return;
    }

    if (appData.ingresoMensual === 0) {
        if (!confirm('No tenés un sueldo configurado. ¿Querés registrar el gasto igual?')) return;
    }

    appData.historial.unshift({ monto, categoria, descripcion, fecha });
    guardarDatos();
    actualizarPantalla();
    const modalExp = document.getElementById('modal-expense');
    modalExp.classList.add('hidden');
    modalExp.querySelectorAll('.calc-widget').forEach(w => w.classList.add('hidden'));
    e.target.reset();
    document.getElementById('amount').value = '';
});

document.getElementById('form-income').addEventListener('submit', (e) => {
    e.preventDefault();
    const valor = parseFloat(document.getElementById('income-amount').value);
    if (isNaN(valor) || valor < 0) {
        alert('Por favor ingresá un monto válido.');
        return;
    }
    appData.ingresoMensual = valor;
    guardarDatos();
    actualizarPantalla();
    const modalInc = document.getElementById('modal-income');
    modalInc.classList.add('hidden');
    modalInc.querySelectorAll('.calc-widget').forEach(w => w.classList.add('hidden'));
    document.getElementById('income-amount').value = '';
});

// --- 8. BORRAR GASTOS ---
document.addEventListener('click', (e) => {
    if (e.target.classList.contains('btn-delete')) {
        const type = e.target.getAttribute('data-type');
        const index = e.target.getAttribute('data-index');
        
        if (type === 'fijo') {
            appData.historialFijos.splice(index, 1);
        } else if (type === 'variable') {
            appData.historial.splice(index, 1);
        } else if (type === 'credito') {
            appData.creditos.splice(index, 1);
        } else if (type === 'extra') {
            appData.ingresosExtras.splice(index, 1);
            renderizarListaExtras();
        }
        
        guardarDatos();
        actualizarPantalla();
    }
});

function renderizarListaFijos() {
    const contenedorFijos = document.getElementById('lista-fijos-container');
    if (!contenedorFijos) return;

    contenedorFijos.innerHTML = '<h4 style="margin-bottom: 0.8rem; color: var(--primary-color); border-bottom: 1px solid #e5e7eb; padding-bottom: 0.5rem;">Tus Gastos Fijos Actuales:</h4>';

    if (!appData.historialFijos || appData.historialFijos.length === 0) {
        contenedorFijos.innerHTML += '<p style="font-size: 0.9rem; color: #6b7280; text-align: center;">No hay gastos fijos cargados.</p>';
        return;
    }

    appData.historialFijos.forEach((gasto, index) => {
        const div = document.createElement('div');
        div.style.cssText = "display: flex; justify-content: space-between; align-items: center; padding: 0.5rem 0; border-bottom: 1px dashed #e5e7eb; font-size: 0.95rem;";

        const nombreDelGasto = gasto.nombre || "Gasto sin nombre";
        const cuotasInfo = gasto.cuotasRestantes != null
            ? `<span style="font-size:0.75rem; color:#f59e0b; font-weight:600; margin-left:6px;">⏳ ${gasto.cuotasRestantes}/${gasto.cuotasOriginales} cuotas</span>`
            : '';
        div.innerHTML = `<span><strong>${nombreDelGasto}</strong>${cuotasInfo}: $ ${gasto.monto.toLocaleString('es-AR')}</span>`;

        const btnBorrar = document.createElement('button');
        btnBorrar.innerText = "🗑️";
        btnBorrar.style.cssText = "background: none; border: none; cursor: pointer; font-size: 1.1rem; color: #ef4444; padding: 0 5px;";
        
        btnBorrar.addEventListener('click', () => {
            if(confirm(`¿Seguro que querés borrar "${nombreDelGasto}"?`)) {
                appData.historialFijos.splice(index, 1);
                guardarDatos();
                actualizarPantalla();
                renderizarListaFijos(); 
            }
        });

        div.appendChild(btnBorrar);
        contenedorFijos.appendChild(div);
    });
}

// --- 9. HISTORIAL DE MESES ---
function renderizarHistorial() {
    historyContainer.innerHTML = ''; 
    
    if (!appData.historialPasado || Object.keys(appData.historialPasado).length === 0) {
        historyContainer.innerHTML = '<p style="text-align: center; color: #6b7280; margin-top: 2rem;">Todavía no hay meses cerrados en el historial.</p>';
        return;
    }

    for (const mes in appData.historialPasado) {
        const datosMes = appData.historialPasado[mes];
        
        const totalFijos = datosMes.gastosFijos ? datosMes.gastosFijos.reduce((sum, item) => sum + item.monto, 0) : 0;
        const totalVariables = datosMes.gastosVariables ? datosMes.gastosVariables.reduce((sum, item) => sum + item.monto, 0) : 0;
        const saldo = (datosMes.ingreso || 0) - totalFijos - totalVariables;

        const [year, month] = mes.split('-');
        const nombreMes = new Date(year, month - 1).toLocaleString('es-AR', { month: 'long', year: 'numeric' });

        const card = document.createElement('div');
        card.style.cssText = "background: var(--card-bg); padding: 1.2rem; border-radius: 8px; margin-bottom: 1rem; border: 1px solid #e5e7eb;";
        card.innerHTML = `
            <h3 style="text-transform: capitalize; color: var(--primary-color); margin-bottom: 0.8rem; border-bottom: 1px solid #e5e7eb; padding-bottom: 0.5rem;">${nombreMes}</h3>
            <div style="display: flex; justify-content: space-between; font-size: 0.95rem; margin-bottom: 0.4rem;">
                <span>Ingreso Declarado:</span> <strong>$ ${datosMes.ingreso ? datosMes.ingreso.toLocaleString('es-AR') : 0}</strong>
            </div>
            ${datosMes.metaAhorro ? `<div style="display: flex; justify-content: space-between; font-size: 0.95rem; margin-bottom: 0.4rem; color: #10b981;">
                <span>Meta de Ahorro:</span> <strong>$ ${datosMes.metaAhorro.toLocaleString('es-AR')}</strong>
            </div>` : ''}
            <div style="display: flex; justify-content: space-between; font-size: 0.95rem; margin-bottom: 0.4rem; color: #ef4444;">
                <span>Gastos Fijos Totales:</span> <strong>- $ ${totalFijos.toLocaleString('es-AR')}</strong>
            </div>
            <div style="display: flex; justify-content: space-between; font-size: 0.95rem; margin-bottom: 0.8rem; color: #ef4444;">
                <span>Gastos Variables Totales:</span> <strong>- $ ${totalVariables.toLocaleString('es-AR')}</strong>
            </div>
            <div style="display: flex; justify-content: space-between; font-weight: bold; font-size: 1.2rem; border-top: 1px solid #e5e7eb; padding-top: 0.8rem; color: ${saldo >= 0 ? '#10b981' : '#ef4444'};">
                <span>Saldo Final:</span> <span>$ ${saldo.toLocaleString('es-AR')}</span>
            </div>
        `;
        historyContainer.appendChild(card);
    }
}

// Historial ahora se maneja desde el sidebar

if (btnCloseHistory) {
    btnCloseHistory.addEventListener('click', () => {
        modalHistory.classList.add('hidden');
    });
}
// --- PWA INSTALL ---
let deferredPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    // En Android muestra el banner nativo automáticamente al hacer clic en la tarjeta de acción
    // Podemos agregar un botón si queremos, por ahora lo guardamos
});

// Detectar iOS y mostrar banner de instrucciones
function esIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
}

function estaInstalada() {
    return window.navigator.standalone === true ||
           window.matchMedia('(display-mode: standalone)').matches;
}

function mostrarBannerIOS() {
    if (esIOS() && !estaInstalada()) {
        const banner = document.getElementById('ios-install-banner');
        if (banner && !sessionStorage.getItem('iosBannerClosed')) {
            setTimeout(() => banner.classList.remove('hidden'), 3000);
        }
    }
}

document.getElementById('ios-banner-close')?.addEventListener('click', () => {
    document.getElementById('ios-install-banner').classList.add('hidden');
    sessionStorage.setItem('iosBannerClosed', '1');
});

// --- FONDO DE EMERGENCIA ---
let mesesEmergencia = 6;
let ahorroActual = 0;

document.getElementById('sidebar-emergency')?.addEventListener('click', () => {
    cerrarSidebar();
    abrirEmergencyFund();
});

document.getElementById('btn-close-emergency')?.addEventListener('click', () => {
    document.getElementById('modal-emergency').classList.add('hidden');
});

document.getElementById('months-selector')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.month-btn');
    if (!btn) return;
    document.querySelectorAll('.month-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    mesesEmergencia = parseInt(btn.dataset.months);
    calcularEmergencia();
});

document.getElementById('ef-saved-btn')?.addEventListener('click', () => {
    const val = parseFloat(document.getElementById('ef-saved-input').value) || 0;
    ahorroActual = val;
    calcularEmergencia();
});

function abrirEmergencyFund() {
    ahorroActual = parseFloat(document.getElementById('ef-saved-input')?.value) || 0;
    document.getElementById('modal-emergency').classList.remove('hidden');
    calcularEmergencia();
}

function calcularEmergencia() {
    const totalFijos     = (appData.historialFijos || []).reduce((s, f) => s + (f.monto || 0), 0);
    const totalVariables = (appData.historial || []).reduce((s, g) => s + (g.monto || 0), 0);
    const totalCreditos  = (appData.creditos || []).reduce((s, c) => s + (c.montoCuota || 0), 0);
    const gastoMensual   = totalFijos + totalVariables + totalCreditos;
    const metaFondo      = gastoMensual * mesesEmergencia;

    const fmt = n => `$ ${Math.round(n).toLocaleString('es-AR')}`;

    document.getElementById('ef-fijos').textContent    = fmt(totalFijos);
    document.getElementById('ef-variables').textContent = fmt(totalVariables);
    document.getElementById('ef-creditos').textContent  = fmt(totalCreditos);
    document.getElementById('ef-mensual').textContent   = fmt(gastoMensual);
    document.getElementById('ef-target').textContent    = fmt(metaFondo);
    document.getElementById('ef-meses-label').textContent = mesesEmergencia;

    // Progreso
    const pct = metaFondo > 0 ? Math.min((ahorroActual / metaFondo) * 100, 100) : 0;
    document.getElementById('ef-progress-bar').style.width = pct + '%';
    document.getElementById('ef-progress-pct').textContent = Math.round(pct) + '%';

    // Consejo
    const advice = document.getElementById('emergency-advice');
    if (pct >= 100) {
        advice.className = 'emergency-advice good';
        advice.innerHTML = '🎉 <strong>¡Felicitaciones!</strong> Ya alcanzaste tu fondo de emergencia. Tu situación financiera es sólida.';
    } else if (pct >= 50) {
        advice.className = 'emergency-advice mid';
        advice.innerHTML = `⚡ <strong>Vas por buen camino.</strong> Tenés el ${Math.round(pct)}% de tu fondo. Te faltan ${fmt(metaFondo - ahorroActual)} para completarlo.`;
    } else {
        advice.className = 'emergency-advice bad';
        advice.innerHTML = `🎯 <strong>Empezá cuanto antes.</strong> Un fondo de emergencia te da tranquilidad financiera. Te faltan ${fmt(metaFondo - ahorroActual)}.`;
    }

    // Plan de ahorro (opciones de cuánto ahorrar por mes)
    const faltante = Math.max(metaFondo - ahorroActual, 0);
    const ingresos = (appData.ingresoMensual || 0) + (appData.ingresosExtras || []).reduce((s,i) => s+(i.monto||0), 0);
    const saldo    = ingresos - gastoMensual;

    const planes = [
        { pct: 10, label: '10% del sueldo' },
        { pct: 20, label: '20% del sueldo' },
        { pct: 30, label: '30% del sueldo' },
        { pct: 50, label: '50% del sueldo' },
    ];

    const grid = document.getElementById('ef-plan-grid');
    grid.innerHTML = planes.map(p => {
        const ahorroMes = Math.round(ingresos * (p.pct / 100));
        const meses = ahorroMes > 0 ? Math.ceil(faltante / ahorroMes) : '∞';
        const tiempo = typeof meses === 'number'
            ? meses <= 1 ? '1 mes'
            : meses < 12 ? `${meses} meses`
            : `${Math.round(meses/12*10)/10} años`
            : '—';
        return `<div class="ef-plan-card">
            <div class="ef-plan-pct">${p.label}</div>
            <div class="ef-plan-amount">${fmt(ahorroMes)}/mes</div>
            <div class="ef-plan-time">→ listo en ${tiempo}</div>
        </div>`;
    }).join('');
}

// --- TEMAS DE COLOR ---
const TEMAS = ['cosmos', 'arctic', 'forest', 'sunset', 'rose', 'midnight', 'peach', 'grape'];

function aplicarTema(tema) {
    TEMAS.forEach(t => document.body.classList.remove(`theme-${t}`));
    if (tema) document.body.classList.add(`theme-${tema}`);
    document.querySelectorAll('.theme-swatch').forEach(s => {
        s.classList.toggle('active', s.dataset.theme === tema);
    });
    localStorage.setItem('temaApp', tema);
}

// Cargar tema guardado (default: arctic = azul original mejorado)
const temaGuardado = localStorage.getItem('temaApp') || 'arctic';
aplicarTema(temaGuardado);

// Click en swatches
document.querySelectorAll('.theme-swatch').forEach(swatch => {
    swatch.addEventListener('click', () => {
        aplicarTema(swatch.dataset.theme);
    });
});

// Mostrar banner iOS cuando el usuario entra a la app
// (se llama desde mostrarApp())

// --- RIPPLE + VIBRACIÓN EN BOTONES DE CALCULADORA ---
document.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('.calc-btn');
    if (!btn) return;

    // Vibración haptica (solo en móviles que lo soporten)
    if (navigator.vibrate) {
        if (btn.classList.contains('equals')) {
            navigator.vibrate(18);       // Igual: vibración un poco más larga
        } else if (btn.classList.contains('clear')) {
            navigator.vibrate([8, 30, 8]); // C: doble pulso
        } else {
            navigator.vibrate(6);         // Números/operadores: toque corto
        }
    }

    // Ripple
    const ripple = document.createElement('span');
    ripple.classList.add('ripple');
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    ripple.style.width = ripple.style.height = size + 'px';
    ripple.style.left = (e.clientX - rect.left - size / 2) + 'px';
    ripple.style.top  = (e.clientY - rect.top  - size / 2) + 'px';
    btn.appendChild(ripple);
    ripple.addEventListener('animationend', () => ripple.remove());
});

// Inicializar calculadoras
document.addEventListener('DOMContentLoaded', () => {
    try {
        setupCalculator('amount', 'widget-amount');
    } catch(e) { console.log("No se pudo cargar la calc de gastos diarios"); }
    
    try {
        setupCalculator('fixed-amount', 'widget-fixed-amount');
    } catch(e) { console.log("No se pudo cargar la calc de gastos fijos"); }

    try {
        setupCalculator('income-amount', 'widget-income-amount');
    } catch(e) { console.log("No se pudo cargar la calc de sueldo"); }

    try {
        setupCalculator('credit-amount', 'widget-credit-amount');
    } catch(e) { console.log("No se pudo cargar la calc de crédito"); }

    try {
        setupCalculator('extra-income-amount', 'widget-extra-income-amount');
    } catch(e) { console.log("No se pudo cargar la calc de ingreso extra"); }
});

function setupCalculator(inputId, widgetId) {
    const input = document.getElementById(inputId);
    const widget = document.getElementById(widgetId);
    
    if(!input || !widget) return;

    input.addEventListener('click', () => {
        document.querySelectorAll('.calc-widget').forEach(w => w.classList.add('hidden'));
        widget.classList.remove('hidden');
    });

    widget.addEventListener('click', (e) => {
        if (!e.target.classList.contains('calc-btn')) return;

        const btn = e.target;
        const currentVal = input.value;

        // Botón Aceptar: resolver y cerrar
        if (btn.classList.contains('close-calc')) {
            if (currentVal && !currentVal.includes('Error')) {
                resolverCuenta(input, currentVal);
            }
            widget.classList.add('hidden');
            return;
        }

        // Botón Cerrar: cerrar sin tocar el valor
        if (btn.classList.contains('cancel-calc')) {
            widget.classList.add('hidden');
            return;
        }

        if (btn.classList.contains('clear')) {
            input.value = '';
        } 
        else if (btn.classList.contains('equals')) {
            resolverCuenta(input, currentVal);
        } 
        else if (btn.classList.contains('operator')) {
            if (!currentVal || currentVal === 'Error') return; // Evita poner un operador vacío
            const ultimoCaracter = currentVal.slice(-1);
            if (['+', '-', '×', '÷'].includes(ultimoCaracter)) {
                input.value = currentVal.slice(0, -1) + btn.textContent;
            } else {
                input.value += btn.textContent;
            }
        } 
        else {
            if(input.value === 'Error' || input.value === 'NaN') input.value = '';
            input.value += btn.textContent;
        }
    });
}

// Función auxiliar para resolver la cuenta sin que tire NaN
function resolverCuenta(input, currentVal) {
    if (!currentVal) return;
    
    try {
        let expresion = currentVal.replace(/×/g, '*').replace(/÷/g, '/');
        
        // Si la expresión termina en un operador (ej: "1500+"), lo cortamos para que no de error
        if (['+', '-', '*', '/'].includes(expresion.slice(-1))) {
            expresion = expresion.slice(0, -1);
        }

        let resultado = new Function('return ' + expresion)();
        
        // Validamos que el resultado sea un número válido antes de imprimirlo
        if (isNaN(resultado) || !isFinite(resultado)) {
            input.value = 'Error';
            setTimeout(() => input.value = '', 1200);
        } else {
            input.value = Math.round(resultado * 100) / 100;
        }
    } catch (error) {
        input.value = 'Error';
        setTimeout(() => input.value = '', 1200);
    }
}
// ══════════════════════════════════════════
// ASESOR IA — LÓGICA PRINCIPAL
// ══════════════════════════════════════════

const PROMPTS_RAPIDOS = {
    resumen: "Dame un resumen completo de mi situación financiera de este mes.",
    gastos: "Analizá mis gastos y decime en qué puedo reducir o eliminar gastos innecesarios.",
    inversion: "Basándote en mi saldo disponible, ¿en qué me recomendás invertir mi plata?",
    meta: "Analizá mi progreso hacia mi meta de ahorro y dame un plan concreto para cumplirla.",
    patron: "Identificá patrones en mis gastos variables y decime cuáles son los más frecuentes o elevados."
};

function obtenerContextoFinanciero() {
    if (!appData) return null;

    const totalExtras = (appData.ingresosExtras || []).reduce((s, i) => s + i.monto, 0);
    const totalFijos = (appData.historialFijos || []).reduce((s, f) => s + f.monto, 0);
    const totalVariables = (appData.historial || []).reduce((s, g) => s + g.monto, 0);
    const totalCreditos = (appData.creditos || []).reduce((s, c) => s + c.montoCuota, 0);
    const ingresoTotal = (appData.ingresoMensual || 0) + totalExtras;
    const totalGastos = totalFijos + totalVariables + totalCreditos;
    const saldo = ingresoTotal - totalGastos;

    // Agrupar variables por categoría
    const catMap = {};
    (appData.historial || []).forEach(g => {
        catMap[g.categoria] = (catMap[g.categoria] || 0) + g.monto;
    });

    // Historial de meses anteriores (últimos 3)
    const mesesPasados = Object.entries(appData.historialPasado || {})
        .sort(([a], [b]) => b.localeCompare(a))
        .slice(0, 3)
        .map(([mes, d]) => {
            const tf = (d.gastosFijos || []).reduce((s, f) => s + f.monto, 0);
            const tv = (d.gastosVariables || []).reduce((s, g) => s + g.monto, 0);
            const [y, m] = mes.split('-');
            const nombre = new Date(y, m - 1).toLocaleString('es-AR', { month: 'long', year: 'numeric' });
            return `- ${nombre}: ingreso $${d.ingreso?.toLocaleString('es-AR')}, gastos totales $${(tf + tv).toLocaleString('es-AR')}, saldo $${((d.ingreso || 0) - tf - tv).toLocaleString('es-AR')}`;
        });

    const [y, m] = (appData.mesActual || '').split('-');
    const nombreMes = appData.mesActual 
        ? new Date(y, m - 1).toLocaleString('es-AR', { month: 'long', year: 'numeric' })
        : 'este mes';

    return `
Datos financieros del usuario para ${nombreMes}:

INGRESOS:
- Sueldo mensual: $${(appData.ingresoMensual || 0).toLocaleString('es-AR')}
- Ingresos adicionales: $${totalExtras.toLocaleString('es-AR')}
- Ingreso total: $${ingresoTotal.toLocaleString('es-AR')}

GASTOS:
- Gastos fijos totales: $${totalFijos.toLocaleString('es-AR')}
  ${(appData.historialFijos || []).map(f => `  · ${f.nombre}: $${f.monto.toLocaleString('es-AR')}${f.cuotasRestantes ? ` (${f.cuotasRestantes} cuotas restantes)` : ''}`).join('\n') || '  (ninguno)'}
- Gastos variables totales: $${totalVariables.toLocaleString('es-AR')}
  Por categoría: ${Object.entries(catMap).map(([k, v]) => `${k}: $${v.toLocaleString('es-AR')}`).join(', ') || 'ninguno'}
  Últimos movimientos: ${(appData.historial || []).slice(0, 5).map(g => `${g.categoria} "${ g.descripcion || ''}" $${g.monto.toLocaleString('es-AR')} (${g.fecha})`).join(' | ') || 'ninguno'}
- Cuotas de crédito: $${totalCreditos.toLocaleString('es-AR')}
  ${(appData.creditos || []).map(c => `  · ${c.nombre} (${c.entidad || ''}): $${c.montoCuota.toLocaleString('es-AR')}/mes, ${c.cuotasRestantes} cuotas restantes`).join('\n') || '  (ninguno)'}

RESUMEN:
- Total gastos: $${totalGastos.toLocaleString('es-AR')}
- Saldo disponible: $${saldo.toLocaleString('es-AR')}
- Meta de ahorro: $${(appData.metaAhorro || 0).toLocaleString('es-AR')}
- Porcentaje de gastos sobre ingresos: ${ingresoTotal > 0 ? Math.round((totalGastos / ingresoTotal) * 100) : 0}%

HISTORIAL RECIENTE:
${mesesPasados.length > 0 ? mesesPasados.join('\n') : '- Sin historial de meses anteriores'}
`.trim();
}

function formatearRespuestaIA(texto) {
    // Convertir markdown básico a HTML legible
    let html = texto
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/#{1,3}\s(.+)/g, '<div class="ai-section">$1</div>')
        .replace(/^[-•]\s(.+)/gm, '<div class="ai-bullet">• $1</div>')
        .replace(/^\d+\.\s(.+)/gm, '<div class="ai-bullet">$&</div>')
        .replace(/\n\n/g, '<br><br>')
        .replace(/\n/g, '<br>');
    return html;
}

function agregarBurbuja(texto, tipo = 'bot') {
    const chatArea = document.getElementById('ai-chat-area');
    if (!chatArea) return;
    const div = document.createElement('div');
    div.className = `ai-bubble ai-bubble--${tipo}`;
    if (tipo === 'bot') {
        div.innerHTML = formatearRespuestaIA(texto);
    } else {
        div.textContent = texto;
    }
    chatArea.appendChild(div);
    chatArea.scrollTop = chatArea.scrollHeight;
    return div;
}

function mostrarTyping() {
    const chatArea = document.getElementById('ai-chat-area');
    if (!chatArea) return null;
    const div = document.createElement('div');
    div.className = 'ai-typing';
    div.id = 'ai-typing-indicator';
    div.innerHTML = '<span></span><span></span><span></span>';
    chatArea.appendChild(div);
    chatArea.scrollTop = chatArea.scrollHeight;
    return div;
}

// URL del backend — cambiá esto cuando deployés a producción
const AI_BACKEND_URL = 'http://localhost:3001/api/ai-advisor';

async function consultarIA(preguntaUsuario) {
    const contexto = obtenerContextoFinanciero();
    if (!contexto) {
        agregarBurbuja('No pude leer tus datos financieros. Asegurate de estar logueado y con datos cargados.', 'bot');
        return;
    }

    const sendBtn = document.getElementById('btn-ai-send');
    const inputEl = document.getElementById('ai-user-input');
    if (sendBtn) sendBtn.disabled = true;
    if (inputEl) inputEl.disabled = true;

    const typingEl = mostrarTyping();

    try {
        const response = await fetch(AI_BACKEND_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contexto,
                pregunta: preguntaUsuario
            })
        });

        if (typingEl) typingEl.remove();

        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            throw new Error(err.error || `Error ${response.status}`);
        }

        const data = await response.json();
        agregarBurbuja(data.respuesta || 'No pude generar una respuesta. Intentá de nuevo.', 'bot');

    } catch (err) {
        if (typingEl) typingEl.remove();
        console.error('Error IA:', err);

        const esCORS = err.message?.includes('Failed to fetch') || err.message?.includes('NetworkError');
        const msg = esCORS
            ? '⚠️ No se pudo conectar con el servidor. Verificá que el backend esté corriendo en localhost:3001.'
            : `Error: ${err.message || 'Intentá de nuevo.'}`;
        agregarBurbuja(msg, 'bot');
    } finally {
        if (sendBtn) sendBtn.disabled = false;
        if (inputEl) { inputEl.disabled = false; inputEl.focus(); }
    }
}

// ── Event Listeners ──

document.getElementById('sidebar-ai-advisor')?.addEventListener('click', () => {
    cerrarSidebar();
    document.getElementById('modal-ai-advisor')?.classList.remove('hidden');
});

document.getElementById('btn-close-ai')?.addEventListener('click', () => {
    document.getElementById('modal-ai-advisor')?.classList.add('hidden');
});

// Chips de acceso rápido
document.querySelectorAll('.ai-chip').forEach(chip => {
    chip.addEventListener('click', () => {
        const key = chip.dataset.prompt;
        const pregunta = PROMPTS_RAPIDOS[key];
        if (!pregunta) return;
        agregarBurbuja(pregunta, 'user');
        consultarIA(pregunta);
    });
});

// Envío manual
document.getElementById('btn-ai-send')?.addEventListener('click', () => {
    const input = document.getElementById('ai-user-input');
    const texto = input?.value.trim();
    if (!texto) return;
    input.value = '';
    agregarBurbuja(texto, 'user');
    consultarIA(texto);
});

document.getElementById('ai-user-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('btn-ai-send')?.click();
    }
});