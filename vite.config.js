import { readFileSync } from 'node:fs'

/** Rapier ships its engine as a bare .wasm import. Fetched as a file of its own, it streams and compresses well. */
const rapier = {
    name: 'rapier-wasm',
    enforce: 'pre',
    load(id) {
        const [file, query] = id.split('?')
        if (query || !file.endsWith('rapier_wasm3d_bg.wasm')) return
        const names = WebAssembly.Module.exports(new WebAssembly.Module(readFileSync(file))).map((e) => e.name)
        return `
            import url from ${JSON.stringify(file + '?url')}
            import * as glue from ${JSON.stringify(file.replace('.wasm', '.js'))}
            const bytes = await fetch(url).then((r) => r.arrayBuffer())
            const { instance } = await WebAssembly.instantiate(bytes, { './rapier_wasm3d_bg.js': glue })
            const { ${names.join(', ')} } = instance.exports
            export { ${names.join(', ')} }`
    },
}

export default {
    root: 'src/',
    publicDir: '../static/',
    plugins: [rapier],
    optimizeDeps: { exclude: ['@dimforge/rapier3d'] },
    server: { host: true },
    build: {
        target: 'es2022', // top-level await
        outDir: '../dist',
        emptyOutDir: true,
        chunkSizeWarningLimit: 900, // three.js alone is ~500 kB minified
    },
}
