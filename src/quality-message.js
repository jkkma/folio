export function qualityMessage(codes) {
 const names = { blur: 'poca nitidez', glare: 'reflejos', cropped: 'bordes posiblemente cortados' }
 const issues = codes.filter(code => names[code]).map(code => names[code])
 return issues.length ? 'La foto podría tener ' + issues.join(', ') + '. Para mejorar la lectura, probá sacar otra foto. Podés escanear esta de todos modos.' : ''
}
