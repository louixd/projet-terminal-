
import { forgotPassword } from './auth.js';

const form = document.getElementById('forgot-form');
const message = document.getElementById('message');

form.addEventListener('submit', async (event) => {

    event.preventDefault();

    const email = document.getElementById('email').value.trim();

    try {

        message.textContent = 'Envoi de l’e-mail…';

        await forgotPassword(email);

        message.textContent =
            'Si un compte correspond à cette adresse, un lien de réinitialisation est envoyé.';

    } catch (error) {

        message.textContent = error instanceof Error
            ? error.message
            : 'Envoi impossible pour le moment. Réessaie plus tard.';

    }

});
