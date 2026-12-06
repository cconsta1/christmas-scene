import App from './App.js'

const canvas = document.querySelector('canvas.webgl')

try {
    new App(canvas)
} catch (error) {
    console.error(error)
    // No WebGL 2: stop the loading animation rather than spinning forever
    document.getElementById('loader')?.classList.add('is-failed')
}
