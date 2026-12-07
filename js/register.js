
import { register } from './auth.js';

const form = document.getElementById('register-form');
const message = document.getElementById('message');

form.addEventListener('submit', async (event) => {

    event.preventDefault();

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const confirmPassword =
        document.getElementById('confirm-password').value;

    if (password !== confirmPassword) {
        message.textContent = 'Les mots de passe ne correspondent pas.';
        return;
    }

    try {

        message.textContent = 'Création du compte…';

        const data = await register(email, password);

        if (data.session) {
            window.location.href = 'dashboard.html';
        } else {
            message.textContent =
                'Compte créé ! Vérifie ta boîte mail pour confirmer ton adresse.';
        }

    } catch (error) {

        message.textContent = error.message;

    }

});
