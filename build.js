// Turns a readable news.json into the news.dat that GD's own news popup reads.
//
//   node tools/news/build.js noticias.json salida/
//
// It writes <salida>/news/news.dat and <salida>/news/news_version.txt, and tells you
// which image files to put next to them. Commit that "news" folder to the repository
// the mod reads (see README.md).

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const b64 = (text) =>
    Buffer.from(String(text ?? ''), 'utf8').toString('base64').split('+').join('-').split('/').join('_');

function build(source, outDir) {
    const data = JSON.parse(fs.readFileSync(source, 'utf8'));
    const items = data.news ?? [];
    if (!items.length) throw new Error('no hay noticias en ' + source);

    const images = [];
    const encoded = [];
    let latest = 0;

    items.forEach((item, index) => {
        const id = Number(item.id ?? items.length - index);
        latest = Math.max(latest, id);

        const blocks = [];
        if (item.text) blocks.push('0,' + b64(item.text));
        if (item.image) {
            const file = item.image.file ?? item.image;
            const width = Number(item.image.width ?? 800);
            const height = Number(item.image.height ?? 454);
            const isVideo = item.image.video ? 1 : 0;
            const key = `news_${id}_${blocks.length}_${path.basename(file).replace(/\.[^.]+$/, '')}` +
                path.extname(file);
            images.push({ from: file, as: key });
            blocks.push(['1', key, width, height, isVideo, b64(item.link ?? '')].join(','));
        }
        else if (item.link) {
            // sin imagen no hay bloque donde colgar el enlace (GD no traga un bloque
            // de imagen vacio), asi que el enlace se escribe al final del texto
            const conEnlace = (item.text ? item.text + String.fromCharCode(10) : '') + item.link;
            if (blocks.length) blocks[blocks.length - 1] = '0,' + b64(conEnlace);
            else blocks.push('0,' + b64(conEnlace));
        }
        if (!blocks.length) return;

        encoded.push([
            '1:' + id,
            '2:' + b64(item.date ?? ''),
            '3:' + b64(item.title ?? ''),
            '4:' + blocks.join('~'),
        ].join(';'));
    });

    const version = Math.max(Number(data.version ?? 1), 1000);
    const plain = `${version},${latest}|` + encoded.join('|');
    const dat = zlib.gzipSync(Buffer.from(plain, 'utf8'))
        .toString('base64').split('+').join('-').split('/').join('_');

    const newsDir = path.join(outDir, 'news');
    fs.mkdirSync(newsDir, { recursive: true });
    fs.writeFileSync(path.join(newsDir, 'news.dat'), dat);
    fs.writeFileSync(path.join(newsDir, 'news_version.txt'), String(version));

    console.log('escrito ' + path.join(newsDir, 'news.dat') + ' (' + encoded.length + ' noticias)');
    console.log('version ' + version + ' — súbela de a uno cada vez que publiques, o el juego usará la copia vieja');
    for (const image of images) {
        const target = path.join(newsDir, image.as);
        if (fs.existsSync(image.from)) {
            fs.copyFileSync(image.from, target);
            console.log('imagen copiada: ' + image.as);
        }
        else console.log('FALTA la imagen ' + image.from + ' — debe quedar como ' + image.as);
    }
}

const [source, outDir] = process.argv.slice(2);
if (!source) {
    console.log('uso: node tools/news/build.js noticias.json [carpeta-de-salida]');
    process.exit(1);
}
build(source, outDir ?? '.');
