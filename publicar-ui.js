// Interfaz para publicar las noticias y los codigos del vault sin tocar archivos.
//
//   node publicar-ui.js      (o doble clic en Publicar.cmd)
//
// Abre una pagina en el navegador. Al pulsar "Publicar en el juego" guarda los
// archivos, genera el news.dat y sube todo al repositorio.

const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');

const raiz = __dirname;
const inicial = 4545;
let puerto = inicial;

// Nada de esto debe tumbar el programa mientras se esta publicando: lo que falle se
// anota en publicar.log y la ventana sigue abierta.
const registro = path.join(raiz, 'publicar.log');
function anotar(texto) {
    try { fs.appendFileSync(registro, new Date().toLocaleString() + "  " + texto + String.fromCharCode(10)); } catch {}
}

process.on('uncaughtException', (error) => {
    anotar('ERROR ' + (error && error.stack ? error.stack : error));
    console.log('Hubo un error, pero sigo abierto. Mira publicar.log si algo no cuadra.');
});
process.on('unhandledRejection', (error) => {
    anotar('ERROR (promesa) ' + (error && error.stack ? error.stack : error));
});
const leerJSON = (archivo, porDefecto) => {
    try { return JSON.parse(fs.readFileSync(path.join(raiz, archivo), 'utf8')); }
    catch { return porDefecto; }
};

function estado() {
    const noticias = leerJSON('noticias.json', { news: [] });
    const vault = leerJSON('news.json', { vault: { codes: [], colors: [] } });
    return {
        noticias: noticias.news ?? [],
        codigos: vault.vault?.codes ?? [],
        colores: vault.vault?.colors ?? [],
    };
}

function guardarImagen(imagen) {
    const coma = imagen.datos.indexOf(',');
    const bytes = Buffer.from(imagen.datos.slice(coma + 1), 'base64');
    const nombre = path.basename(imagen.nombre).replace(/[^A-Za-z0-9._-]/g, '_');
    fs.writeFileSync(path.join(raiz, nombre), bytes);
    return nombre;
}

function guardarSinSubir(datos) {
    const anterior = leerJSON('noticias.json', { version: 0 });
    const noticias = (datos.noticias ?? []).map((noticia) => {
        const copia = { ...noticia };
        if (copia.imagenNueva) {
            const nombre = guardarImagen(copia.imagenNueva);
            copia.image = { file: nombre, width: 800, height: 454 };
            delete copia.imagenNueva;
        }
        return copia;
    });
    fs.writeFileSync(path.join(raiz, 'noticias.json'), JSON.stringify({ version: Number(anterior.version ?? 0), news: noticias }, null, 2));

    const vault = leerJSON('news.json', { vault: {} });
    vault.vault = {
        codes: (datos.codigos ?? []).filter((c) => (c.code ?? '').trim()),
        colors: datos.colores ?? vault.vault.colors ?? [],
    };
    fs.writeFileSync(path.join(raiz, 'news.json'), JSON.stringify(vault, null, 2));
}
function publicar(datos) {
    const lineas = [];
    const correr = (programa, args) => {
        const salida = execFileSync(programa, args, { cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        if (salida.trim()) lineas.push(salida.trim());
    };

    // las noticias, con el numero de version subido para que el juego se las baje
    const anterior = leerJSON('noticias.json', { version: 0 });
    const noticias = (datos.noticias ?? []).map((noticia) => {
        const copia = { ...noticia };
        if (copia.imagenNueva) {
            const nombre = guardarImagen(copia.imagenNueva);
            copia.image = { file: nombre, width: 800, height: 454 };
            lineas.push('Imagen guardada: ' + nombre);
            delete copia.imagenNueva;
        }
        return copia;
    });
    // por encima de las de RobTop (iban por la 8): GD solo se baja el archivo si el
    // numero es mayor que el que ya tiene guardado
    const version = Math.max(Number(anterior.version ?? 0) + 1, 1000);
    fs.writeFileSync(path.join(raiz, 'noticias.json'), JSON.stringify({ version, news: noticias }, null, 2));
    lineas.push('Version de las noticias: ' + version);

    // los codigos del vault
    const vault = leerJSON('news.json', { vault: {} });
    vault.vault = {
        codes: (datos.codigos ?? []).filter((c) => (c.code ?? '').trim()),
        colors: datos.colores ?? vault.vault.colors ?? [],
    };
    fs.writeFileSync(path.join(raiz, 'news.json'), JSON.stringify(vault, null, 2));
    lineas.push('Codigos del vault: ' + vault.vault.codes.length);

    correr(process.execPath, ['build.js', 'noticias.json', '.']);
    correr('git', ['add', '-A']);
    try { correr("git", ["commit", "-m", "Actualizar noticias y codigos"]); }
    catch (error) {
        const texto = String(error.stdout ?? "") + String(error.stderr ?? "");
        // git sale con error tambien cuando no hay nada que guardar, y eso no es un fallo
        if (!/nothing to commit|nada para hacer commit|working tree clean/i.test(texto)) throw error;
        lineas.push("No habia nada nuevo que guardar.");
    }
    correr('git', ['push']);

    lineas.push('');
    lineas.push('Publicado. Reinicia el juego para verlo.');
    return lineas.join('\n');
}

const servidor = http.createServer((pedido, respuesta) => {
    pedido.on('error', (error) => anotar('peticion cortada: ' + error.message));
    respuesta.on('error', (error) => anotar('respuesta cortada: ' + error.message));
    if (pedido.url === '/' || pedido.url === '/index.html') {
        respuesta.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        respuesta.end(fs.readFileSync(path.join(raiz, 'ui.html')));
        return;
    }
    if (pedido.url === '/api/estado') {
        respuesta.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        respuesta.end(JSON.stringify(estado()));
        return;
    }
    if (pedido.url === '/api/guardar' && pedido.method === 'POST') {
        let cuerpo = '';
        pedido.on('data', (trozo) => { cuerpo += trozo; });
        pedido.on('end', () => {
            let resultado;
            try { guardarSinSubir(JSON.parse(cuerpo)); resultado = { ok: true }; }
            catch (error) { resultado = { ok: false, log: String(error.message) }; }
            respuesta.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            respuesta.end(JSON.stringify(resultado));
        });
        return;
    }
    if (pedido.url === '/api/publicar' && pedido.method === 'POST') {
        let cuerpo = '';
        pedido.on('data', (trozo) => { cuerpo += trozo; });
        pedido.on('end', () => {
            let resultado;
            try { resultado = { ok: true, log: publicar(JSON.parse(cuerpo)) }; }
            catch (error) {
                const detalle = error.stderr ? String(error.stderr) : String(error.message);
                resultado = { ok: false, log: 'No se pudo publicar:\n\n' + detalle };
            }
            respuesta.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            respuesta.end(JSON.stringify(resultado));
        });
        return;
    }
    respuesta.writeHead(404);
    respuesta.end('no hay nada aqui');
});

// si el puerto esta ocupado (por ejemplo, la interfaz ya estaba abierta) prueba el siguiente
servidor.on('error', (error) => {
    if (error.code !== 'EADDRINUSE') throw error;
    const direccion = 'http://127.0.0.1:' + puerto;
    console.log('La interfaz ya estaba abierta en ' + direccion + ', uso esa.');
    try { execFileSync('cmd', ['/c', 'start', '', direccion], { stdio: 'ignore' }); } catch {}
    process.exit(0);
});

servidor.on('listening', () => {
    const direccion = 'http://127.0.0.1:' + puerto;
    console.log('Interfaz abierta en ' + direccion);
    console.log('Cierra esta ventana cuando termines.');
    if (!process.argv.includes('--sin-navegador')) {
        try { execFileSync('cmd', ['/c', 'start', '', direccion], { stdio: 'ignore' }); } catch {}
    }
});

servidor.on('clientError', (error, socket) => {
    anotar('cliente raro: ' + error.message);
    try { socket.destroy(); } catch {}
});

servidor.listen(puerto, '127.0.0.1');
