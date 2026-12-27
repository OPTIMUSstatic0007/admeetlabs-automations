const $ = id => document.getElementById(id)
$('calc').oninput = () => { const [s, c, m] = ['sales', 'cut', 'move'].map(k => $(k).value === '' ? NaN : Number($(k).value)); const ok = s >= 0 && c >= 0 && c <= 100 && m >= 0 && m <= 100; $('answer').textContent = ok ? `₹${Math.round(s * c * m / 1e4).toLocaleString('en-IN')} a month in commission` : 'Fill in all three' }
$('calc').onsubmit = e => e.preventDefault()
