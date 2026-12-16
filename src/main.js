import { createApp } from 'vue'
import App from './App.vue'
import './shadcn.css'
import './style.css'

createApp(App).mount('#folio')
import('./app.js').then(({ allIssues }) => { window.allIssues = allIssues })
