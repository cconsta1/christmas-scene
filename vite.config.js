export default {
    root: 'src/',
    publicDir: '../static/',
    server: { host: true },
    build: {
        outDir: '../dist',
        emptyOutDir: true,
        chunkSizeWarningLimit: 700, // three.js alone is ~500 kB minified
    },
}
