const STORAGE_KEY = 'tradio-language';
export const LANGUAGES = { fr: 'Français', en: 'English', es: 'Español' };
const ORDER = ['fr', 'en', 'es'];

// Each row: [français, English, español]
const ROWS = [
    // Navigation and home
    ['Graphiques', 'Charts', 'Gráficos'],
    ['Marchés', 'Markets', 'Mercados'],
    ['Tarifs', 'Pricing', 'Precios'],
    ['Accueil', 'Home', 'Inicio'],
    ['Entraîne-toi sur les actions, les indices, les cryptos et le forex avec un compte démo de 100 000 $, puis compare tes résultats à ceux des autres traders.', 'Practise on stocks, indices, crypto and forex with a $100,000 demo account, then compare your results with other traders.', 'Practica con acciones, índices, criptos y forex con una cuenta demo de 100 000 $ y compara tus resultados con los de otros traders.'],
    ['Les outils pour apprendre à lire un marché.', 'The tools to learn how to read a market.', 'Las herramientas para aprender a leer un mercado.'],
    ['Volume profile, moyennes mobiles, bandes de Bollinger et Fibonacci, chacun avec ses réglages.', 'Volume profile, moving averages, Bollinger bands and Fibonacci, each with its own settings.', 'Perfil de volumen, medias móviles, bandas de Bollinger y Fibonacci, cada uno con sus ajustes.'],
    ['Actions et ETF américains, indices, cryptos et paires forex.', 'US stocks and ETFs, indices, crypto and forex pairs.', 'Acciones y ETF de EE. UU., índices, criptos y pares forex.'],
    ['Rejoue l’historique et entraîne-toi sur un compte séparé, sans attendre le marché.', 'Replay history and practise on a separate account, without waiting for the market.', 'Reproduce el historial y practica en una cuenta aparte, sin esperar al mercado.'],
    ['Choisis par où commencer.', 'Choose where to start.', 'Elige por dónde empezar.'],
    ['Pages du site', 'Site pages', 'Páginas del sitio'],
    ['Analyser et passer des ordres', 'Analyse and place orders', 'Analizar y enviar órdenes'],
    ['Voir ce qui bouge aujourd’hui', 'See what is moving today', 'Ver qué se mueve hoy'],
    ['Suivre tes positions', 'Track your positions', 'Seguir tus posiciones'],
    ['Passer une évaluation simulée', 'Take a simulated evaluation', 'Hacer una evaluación simulada'],
    ['Faire les exercices', 'Do the exercises', 'Hacer los ejercicios'],
    ['Découvrir le projet', 'Learn about the project', 'Descubrir el proyecto'],
    ['Mesure-toi aux autres traders.', 'See how you compare with other traders.', 'Mídete con otros traders.'],
    ['Le classement compare les gains et les pertes des sept derniers jours, sur le compte démo ou sur les comptes prop firm.', 'The ranking compares gains and losses over the last seven days, on the demo account or on prop firm accounts.', 'La clasificación compara las ganancias y las pérdidas de los últimos siete días, en la cuenta demo o en las cuentas prop firm.'],
    ['Ton compte démo de 100 000 $ t’attend.', 'Your $100,000 demo account is waiting.', 'Tu cuenta demo de 100 000 $ te espera.'],
    ['Gratuit, sans argent réel, avec un levier jusqu’à 10×.', 'Free, no real money, with leverage up to 10×.', 'Gratis, sin dinero real, con un apalancamiento de hasta 10×.'],
    ['Essayer sans compte', 'Try without an account', 'Probar sin cuenta'],
    ['Ouvrir les graphiques', 'Open the charts', 'Abrir los gráficos'],
    ['Créer un compte gratuit', 'Create a free account', 'Crear una cuenta gratis'],
    ['solde de départ', 'starting balance', 'saldo inicial'],
    ['Classement P&L', 'Leaderboard P&L', 'Clasificación P&L'],
    ['Semaine', 'Week', 'Semana'],
    ['Mois', 'Month', 'Mes'],
    ['Graphiques et indicateurs', 'Charts and indicators', 'Gráficos e indicadores'],
    ['Plusieurs marchés', 'Several markets', 'Varios mercados'],
    ['Classement', 'Leaderboard', 'Clasificación'],
    ['Les comptes sont classés par P&L sur la dernière semaine ou le dernier mois.', 'Accounts are ranked by P&L over the last week or month.', 'Las cuentas se clasifican por P&L de la última semana o del último mes.'],
    ['Le classement est momentanément indisponible.', 'Leaderboard is temporarily unavailable.', 'La clasificación no está disponible por el momento.'],
    ['S’inscrire', 'Register', 'Registrarse'],
    ['À propos', 'About us', 'Sobre nosotros'],
    ['À propos', 'About Us', 'Sobre nosotros'],
    ['Tradio réunit graphiques, outils de marché et paramètres de compte au même endroit. Notre but est de rendre l’exploration des marchés plus claire et plus accessible, avec les outils utiles toujours à portée de main.', 'Tradio brings charts, market tools and account settings together in one place. Our aim is to make exploring the markets feel clearer and more approachable, with a focused experience that keeps the tools you need close at hand.', 'Tradio reúne gráficos, herramientas de mercado y ajustes de cuenta en un solo lugar. Nuestro objetivo es que explorar los mercados sea más claro y accesible, con las herramientas útiles siempre a mano.'],
    ['Langue', 'Language', 'Idioma'],
    ['Choisis la langue de l’interface.', 'Choose the interface language.', 'Elige el idioma de la interfaz.'],

    // Auth pages
    ['Bon retour', 'Welcome back', 'Bienvenido de nuevo'],
    ['Mot de passe oublié ?', 'Forgot password?', '¿Olvidaste tu contraseña?'],
    ['Se connecter', 'Login', 'Iniciar sesión'],
    ['Pas encore de compte ?', "Don't have an account?", '¿Aún no tienes cuenta?'],
    ['Mot de passe', 'Password', 'Contraseña'],
    ['Adresse e-mail', 'Email address', 'Correo electrónico'],
    ['Crée ton compte', 'Create your account', 'Crea tu cuenta'],
    ['Créer le compte', 'Create account', 'Crear cuenta'],
    ['Déjà un compte ?', 'Already have an account?', '¿Ya tienes cuenta?'],
    ['Confirmer le mot de passe', 'Confirm password', 'Confirmar contraseña'],
    ['Mot de passe oublié ?', 'Forgot your password?', '¿Olvidaste tu contraseña?'],
    ['Saisis ton e-mail pour recevoir un lien de réinitialisation.', 'Enter your email to receive a reset link.', 'Introduce tu correo para recibir un enlace de restablecimiento.'],
    ['Envoyer le lien', 'Send reset link', 'Enviar enlace'],
    ['Retour à la connexion', 'Back to login', 'Volver al inicio de sesión'],
    ['Choisir un nouveau mot de passe', 'Choose a new password', 'Elegir una nueva contraseña'],
    ['Modifier le mot de passe', 'Change password', 'Cambiar contraseña'],
    ['Nouveau mot de passe', 'New password', 'Nueva contraseña'],
    ['Confirmer le nouveau mot de passe', 'Confirm new password', 'Confirmar nueva contraseña'],
    ['Connexion…', 'Connecting...', 'Conectando…'],

    // Profile
    ['Retour à l’accueil', 'Back to home', 'Volver al inicio'],
    ['PARAMÈTRES DU COMPTE', 'ACCOUNT SETTINGS', 'AJUSTES DE LA CUENTA'],
    ['Mon profil', 'My profile', 'Mi perfil'],
    ['Gère tes informations et les paramètres de ton compte.', 'Manage your details and account settings.', 'Gestiona tus datos y los ajustes de tu cuenta.'],
    ['Photo de profil', 'Profile picture', 'Foto de perfil'],
    ['Choisis une image pour personnaliser ton profil.', 'Choose an image to personalise your profile.', 'Elige una imagen para personalizar tu perfil.'],
    ['Choisir une photo', 'Choose a photo', 'Elegir una foto'],
    ['Supprimer la photo', 'Remove photo', 'Eliminar la foto'],
    ['PNG, JPEG ou WebP · 5 Mo maximum', 'PNG, JPEG or WebP · 5 MB maximum', 'PNG, JPEG o WebP · 5 MB como máximo'],
    ['Nom d’utilisateur', 'Username', 'Nombre de usuario'],
    ['3 à 24 lettres, chiffres ou tirets bas. Le nom doit être unique.', '3 to 24 letters, digits or underscores. The name must be unique.', 'De 3 a 24 letras, cifras o guiones bajos. El nombre debe ser único.'],
    ['Enregistrer les modifications', 'Save changes', 'Guardar cambios'],
    ['Cette adresse sert à te connecter et à sécuriser ton compte.', 'This address is used to sign in and secure your account.', 'Esta dirección se usa para iniciar sesión y proteger tu cuenta.'],
    ['E-mail du compte', 'Account email', 'Correo de la cuenta'],
    ['Un lien de vérification sera envoyé à l’adresse e-mail de ton compte pour choisir un nouveau mot de passe.', 'We will send a verification link to your account email so you can choose a new password.', 'Te enviaremos un enlace de verificación al correo de tu cuenta para elegir una nueva contraseña.'],
    ['Réinitialiser le mot de passe', 'Reset password', 'Restablecer contraseña'],
    ['Apparence', 'Appearance', 'Apariencia'],
    ['Choisis le thème à utiliser sur Tradio.', 'Choose the theme to use on Tradio.', 'Elige el tema que quieres usar en Tradio.'],
    ['Mode sombre', 'Dark mode', 'Modo oscuro'],
    ['Mode clair', 'Light mode', 'Modo claro'],
    ['Session', 'Session', 'Sesión'],
    ['Déconnecte-toi ou change de compte sur cet appareil.', 'Sign out here or switch account on this device.', 'Cierra sesión aquí o cambia de cuenta en este dispositivo.'],
    ['Se déconnecter', 'Sign out', 'Cerrar sesión'],
    ['Se connecter avec un autre compte', 'Sign in with another account', 'Iniciar sesión con otra cuenta'],
    ['Supprimer le compte', 'Delete account', 'Eliminar la cuenta'],
    ['Cette action est définitive. Ton compte et ton profil seront supprimés.', 'This action is permanent. Your account and profile will be deleted.', 'Esta acción es definitiva. Se eliminarán tu cuenta y tu perfil.'],
    ['Supprimer définitivement mon compte', 'Permanently delete my account', 'Eliminar mi cuenta definitivamente'],

    // Chart page: actions and toolbar
    ['Acheter / Long', 'Buy / Long', 'Comprar / Long'],
    ['Vendre / Short', 'Sell / Short', 'Vender / Short'],
    ['Historique', 'History', 'Historial'],
    ['Glisse l’entrée vers le haut (TP) ou le bas (SL) · double-clic sur un dessin pour le paramétrer · compte démo 100 000 $', 'Drag the entry up (TP) or down (SL) · double-click a drawing to configure it · $100,000 demo account', 'Arrastra la entrada hacia arriba (TP) o abajo (SL) · doble clic en un dibujo para configurarlo · cuenta demo de 100 000 $'],
    ['Dessin sélectionné', 'Selected drawing', 'Dibujo seleccionado'],
    ['Paramètres', 'Settings', 'Ajustes'],
    ['Supprimer', 'Delete', 'Eliminar'],
    ['Hors ligne', 'Offline', 'Sin conexión'],
    ['Temps réel', 'Real time', 'Tiempo real'],
    ['Actualisé toutes les 2 min', 'Refreshed every 2 min', 'Actualizado cada 2 min'],
    ['Indicateurs', 'Indicators', 'Indicadores'],
    ['Apparence', 'Appearance', 'Apariencia'],
    ['Lecture', 'Play', 'Reproducir'],
    ['Pause', 'Pause', 'Pausa'],
    ['+1 bougie', '+1 candle', '+1 vela'],
    ['Vitesse', 'Speed', 'Velocidad'],
    ['Quitter le replay', 'Exit replay', 'Salir del replay'],
    ['Clique sur une bougie pour choisir le point de départ.', 'Click a candle to choose the starting point.', 'Haz clic en una vela para elegir el punto de inicio.'],
    ['Un graphique', 'One chart', 'Un gráfico'],
    ['Deux graphiques côte à côte', 'Two charts side by side', 'Dos gráficos en paralelo'],
    ['Trois graphiques', 'Three charts', 'Tres gráficos'],
    ['Quatre graphiques', 'Four charts', 'Cuatro gráficos'],
    ['Rechercher un symbole', 'Search for a symbol', 'Buscar un símbolo'],
    ['Recherche de symbole', 'Symbol search', 'Búsqueda de símbolo'],
    ['Symbole ou nom (ex. AAPL, Bitcoin, EUR/USD)', 'Symbol or name (e.g. AAPL, Bitcoin, EUR/USD)', 'Símbolo o nombre (p. ej. AAPL, Bitcoin, EUR/USD)'],
    ['Entrée pour charger le symbole saisi · Échap pour fermer', 'Enter to load the typed symbol · Esc to close', 'Intro para cargar el símbolo · Esc para cerrar'],
    ['Utiliser ce symbole', 'Use this symbol', 'Usar este símbolo'],
    ['Tout', 'All', 'Todo'],
    ['Actions', 'Stocks', 'Acciones'],
    ['Indices', 'Indices', 'Índices'],
    ['Matières premières', 'Commodities', 'Materias primas'],
    ['Récents', 'Recent', 'Recientes'],
    ['Populaires', 'Popular', 'Populares'],
    ['Aucun résultat', 'No results', 'Sin resultados'],
    ['Unité de temps', 'Timeframe', 'Temporalidad'],
    ['Curseur : sélectionner, déplacer, glisser TP / SL', 'Cursor: select, move, drag TP / SL', 'Cursor: seleccionar, mover, arrastrar TP / SL'],
    ['Ligne horizontale', 'Horizontal line', 'Línea horizontal'],
    ['Ligne horizontale (double-clic : réglages)', 'Horizontal line (double-click: settings)', 'Línea horizontal (doble clic: ajustes)'],
    ['Ligne de tendance', 'Trend line', 'Línea de tendencia'],
    ['Ligne de tendance (double-clic : réglages)', 'Trend line (double-click: settings)', 'Línea de tendencia (doble clic: ajustes)'],
    ['Rectangle (double-clic : réglages)', 'Rectangle (double-click: settings)', 'Rectángulo (doble clic: ajustes)'],
    ['Retracement de Fibonacci', 'Fibonacci retracement', 'Retroceso de Fibonacci'],
    ['Retracement de Fibonacci (double-clic : réglages)', 'Fibonacci retracement (double-click: settings)', 'Retroceso de Fibonacci (doble clic: ajustes)'],
    ['Volume profile à plage fixe : glisser pour délimiter', 'Fixed-range volume profile: drag to set the range', 'Perfil de volumen de rango fijo: arrastra para delimitar'],
    ['Volume profile à plage fixe : glisser pour délimiter (double-clic : réglages)', 'Fixed-range volume profile: drag to set the range (double-click: settings)', 'Perfil de volumen de rango fijo: arrastra para delimitar (doble clic: ajustes)'],
    ['Volume profile à plage fixe', 'Fixed-range volume profile', 'Perfil de volumen de rango fijo'],
    ['Rayon', 'Ray', 'Rayo'],
    ['Rayon (double-clic : réglages)', 'Ray (double-click: settings)', 'Rayo (doble clic: ajustes)'],
    ['Ligne verticale', 'Vertical line', 'Línea vertical'],
    ['Ligne verticale (double-clic : réglages)', 'Vertical line (double-click: settings)', 'Línea vertical (doble clic: ajustes)'],
    ['Flèche', 'Arrow', 'Flecha'],
    ['Flèche (double-clic : réglages)', 'Arrow (double-click: settings)', 'Flecha (doble clic: ajustes)'],
    ['Texte', 'Text', 'Texto'],
    ['Texte (double-clic : réglages)', 'Text (double-click: settings)', 'Texto (doble clic: ajustes)'],
    ['Règle : écart de prix et durée', 'Ruler: price change and duration', 'Regla: variación de precio y duración'],
    ['Règle : écart de prix et durée (double-clic : réglages)', 'Ruler: price change and duration (double-click: settings)', 'Regla: variación de precio y duración (doble clic: ajustes)'],
    ['Règle (prix et durée)', 'Ruler (price and duration)', 'Regla (precio y duración)'],
    ['Position longue', 'Long position', 'Posición larga'],
    ['Position courte', 'Short position', 'Posición corta'],
    ['Position longue : cible, stop et ratio risque / rendement', 'Long position: target, stop and risk / reward ratio', 'Posición larga: objetivo, stop y ratio riesgo / beneficio'],
    ['Position longue : cible, stop et ratio risque / rendement (double-clic : réglages)', 'Long position: target, stop and risk / reward ratio (double-click: settings)', 'Posición larga: objetivo, stop y ratio riesgo / beneficio (doble clic: ajustes)'],
    ['Position courte : cible, stop et ratio risque / rendement', 'Short position: target, stop and risk / reward ratio', 'Posición corta: objetivo, stop y ratio riesgo / beneficio'],
    ['Position courte : cible, stop et ratio risque / rendement (double-clic : réglages)', 'Short position: target, stop and risk / reward ratio (double-click: settings)', 'Posición corta: objetivo, stop y ratio riesgo / beneficio (doble clic: ajustes)'],
    ['Afficher / masquer les dessins', 'Show / hide drawings', 'Mostrar / ocultar dibujos'],
    ['Masquer les dessins', 'Hide drawings', 'Ocultar dibujos'],
    ['Afficher les dessins', 'Show drawings', 'Mostrar dibujos'],
    ['Effacer tous les dessins du ticker', 'Clear all drawings for this symbol', 'Borrar todos los dibujos del símbolo'],
    ['Mode replay : rejouer l’historique bougie par bougie', 'Replay mode: replay history candle by candle', 'Modo replay: reproducir el historial vela a vela'],
    ['Apparence du graphique', 'Chart appearance', 'Apariencia del gráfico'],
    ['Avancer d’une bougie', 'Step one candle forward', 'Avanzar una vela'],
    ['Préparer l’ordre', 'Prepare the order', 'Preparar la orden'],
    ['Définir par défaut', 'Set as default', 'Establecer por defecto'],
    ['Valeurs par défaut', 'Default values', 'Valores por defecto'],

    // Indicators and settings labels
    ['Moyenne mobile simple', 'Simple moving average', 'Media móvil simple'],
    ['Moyenne mobile exponentielle', 'Exponential moving average', 'Media móvil exponencial'],
    ['Bandes de Bollinger', 'Bollinger bands', 'Bandas de Bollinger'],
    ['Stochastique', 'Stochastic', 'Estocástico'],
    ['Couleur', 'Colour', 'Color'],
    ['Épaisseur', 'Width', 'Grosor'],
    ['Période', 'Period', 'Periodo'],
    ['Source', 'Source', 'Fuente'],
    ['Style de ligne', 'Line style', 'Estilo de línea'],
    ['Fond', 'Background', 'Fondo'],
    ['Bougie haussière', 'Bullish candle', 'Vela alcista'],
    ['Bougie baissière', 'Bearish candle', 'Vela bajista'],
    ['Mèches colorées', 'Coloured wicks', 'Mechas de color'],
    ['Grille', 'Grid', 'Cuadrícula'],
    ['Ligne du dernier cours', 'Last price line', 'Línea del último precio'],
    ['Opacité', 'Opacity', 'Opacidad'],
    ['Afficher le prix', 'Show price', 'Mostrar precio'],
    ['Afficher les prix', 'Show prices', 'Mostrar precios'],
    ['Taille du compte (USD)', 'Account size (USD)', 'Tamaño de la cuenta (USD)'],
    ['Risque par trade (%)', 'Risk per trade (%)', 'Riesgo por operación (%)'],
    ['Zone de gain', 'Profit zone', 'Zona de ganancia'],
    ['Zone de perte', 'Loss zone', 'Zona de pérdida'],

    // Order ticket
    ['Ordre simulé', 'Simulated order', 'Orden simulada'],
    ['Connecte-toi', 'Sign in', 'Inicia sesión'],
    ['pour ouvrir et retrouver tes positions.', 'to open and keep track of your positions.', 'para abrir y recuperar tus posiciones.'],
    ['te donne 100 000 $ virtuels.', 'gives you $100,000 in virtual funds.', 'te da 100 000 $ virtuales.'],
    ['Long · achat', 'Long · buy', 'Long · compra'],
    ['Short · vente à découvert', 'Short · short sale', 'Short · venta en corto'],
    ['Moyenne mobile du volume', 'Volume moving average', 'Media móvil del volumen'],
    ['Période de la moyenne', 'Average period', 'Periodo de la media'],
    ['Couleur de la moyenne', 'Average colour', 'Color de la media'],
    ['Couleur des niveaux', 'Level colour', 'Color de los niveles'],
    ['Bordure', 'Border', 'Borde'],
    ['Remplissage', 'Fill', 'Relleno'],
    ['Verrouiller', 'Lock', 'Bloquear'],
    ['Déverrouiller', 'Unlock', 'Desbloquear'],
    ['Dupliquer', 'Duplicate', 'Duplicar'],
    ['Tous les réglages', 'All settings', 'Todos los ajustes'],
    ['Personnalisée', 'Custom', 'Personalizado'],
    ['Indices et références', 'Indices and benchmarks', 'Índices y referencias'],
    ['Carte du marché crypto', 'Crypto market map', 'Mapa del mercado cripto'],
    ['Taille selon la capitalisation, couleur selon la variation sur la période. Stablecoins et jetons enveloppés exclus.', 'Size follows market cap, colour follows the change over the period. Stablecoins and wrapped tokens excluded.', 'Tamaño según la capitalización, color según la variación del periodo. Stablecoins y tokens envueltos excluidos.'],
    ['Contrats à terme perpétuels', 'Perpetual futures', 'Futuros perpetuos'],
    ['Contrat', 'Contract', 'Contrato'],
    ['Prix de marque', 'Mark price', 'Precio de marca'],
    ['Financement', 'Funding', 'Financiación'],
    ['Prochain', 'Next', 'Próximo'],
    ['Écart au comptant', 'Basis to spot', 'Diferencia con el contado'],
    ['Acheteurs / vendeurs', 'Longs / shorts', 'Compradores / vendedores'],
    ['Cryptos les plus recherchées', 'Trending cryptos', 'Criptos más buscadas'],
    ['Capitalisation crypto', 'Crypto market cap', 'Capitalización cripto'],
    ['Dominance Bitcoin', 'Bitcoin dominance', 'Dominancia de Bitcoin'],
    ['Peur et avidité', 'Fear and greed', 'Miedo y codicia'],
    ['Peur extrême', 'Extreme fear', 'Miedo extremo'],
    ['Peur', 'Fear', 'Miedo'],
    ['Neutre', 'Neutral', 'Neutral'],
    ['Avidité', 'Greed', 'Codicia'],
    ['Avidité extrême', 'Extreme greed', 'Codicia extrema'],
    ['Données indisponibles pour le moment.', 'Data unavailable right now.', 'Datos no disponibles por el momento.'],
    ['Sources : Binance (cryptos et contrats à terme), CoinGecko (capitalisations et tendances), Alternative.me (peur et avidité), FRED (indices, clôtures de la veille), Twelve Data (or, forex).', 'Sources: Binance (crypto and futures), CoinGecko (market caps and trends), Alternative.me (fear and greed), FRED (indices, previous close), Twelve Data (gold, forex).', 'Fuentes: Binance (criptos y futuros), CoinGecko (capitalizaciones y tendencias), Alternative.me (miedo y codicia), FRED (índices, cierre anterior), Twelve Data (oro, forex).'],
    ['Cours et ordres vérifiés en continu tant que cette page est ouverte.', 'Prices and orders are checked continuously while this page is open.', 'Precios y órdenes comprobados de forma continua mientras esta página esté abierta.'],
    ['Marchés émergents (via l’ETF EEM)', 'Emerging markets (via the EEM ETF)', 'Mercados emergentes (vía el ETF EEM)'],
    ['Pétrole WTI / Dollar', 'WTI crude oil / Dollar', 'Petróleo WTI / Dólar'],
    ['Cours du marché Binance, coté en USDT (stablecoin indexé sur le dollar). Il peut s’écarter d’environ 0,1 % du cours en dollars.', 'Binance market price, quoted in USDT (a dollar-pegged stablecoin). It can differ from the dollar price by about 0.1%.', 'Precio del mercado Binance, cotizado en USDT (stablecoin vinculada al dólar). Puede diferir alrededor de un 0,1 % del precio en dólares.'],
    ['Cours du marché Bitstamp, coté en dollars.', 'Bitstamp market price, quoted in dollars.', 'Precio del mercado Bitstamp, cotizado en dólares.'],
    ['Rayon horizontal', 'Horizontal ray', 'Rayo horizontal'],
    ['Ligne croisée', 'Cross line', 'Línea cruzada'],
    ['Canal parallèle', 'Parallel channel', 'Canal paralelo'],
    ['Ellipse', 'Ellipse', 'Elipse'],
    ['Étiquette de prix', 'Price label', 'Etiqueta de precio'],
    ['Ligne médiane', 'Middle line', 'Línea media'],
    ['Rayon horizontal (double-clic : réglages)', 'Horizontal ray (double-click: settings)', 'Rayo horizontal (doble clic: ajustes)'],
    ['Ligne croisée (double-clic : réglages)', 'Cross line (double-click: settings)', 'Línea cruzada (doble clic: ajustes)'],
    ['Canal parallèle (double-clic : réglages)', 'Parallel channel (double-click: settings)', 'Canal paralelo (doble clic: ajustes)'],
    ['Ellipse (double-clic : réglages)', 'Ellipse (double-click: settings)', 'Elipse (doble clic: ajustes)'],
    ['Étiquette de prix (double-clic : réglages)', 'Price label (double-click: settings)', 'Etiqueta de precio (doble clic: ajustes)'],
    ['FRED · clôtures quotidiennes', 'FRED · daily closes', 'FRED · cierres diarios'],
    ['Indice publié en clôture quotidienne, avec un jour ouvré de délai. Chaque bougie va de la clôture précédente à la clôture du jour.', 'Index published as a daily close, one business day late. Each candle runs from the previous close to the day’s close.', 'Índice publicado como cierre diario, con un día hábil de retraso. Cada vela va del cierre anterior al cierre del día.'],
    ['S&P 500 (clôtures quotidiennes)', 'S&P 500 (daily closes)', 'S&P 500 (cierres diarios)'],
    ['Nasdaq 100 (clôtures quotidiennes)', 'Nasdaq 100 (daily closes)', 'Nasdaq 100 (cierres diarios)'],
    ['Nasdaq Composite (clôtures quotidiennes)', 'Nasdaq Composite (daily closes)', 'Nasdaq Composite (cierres diarios)'],
    ['Dow Jones (clôtures quotidiennes)', 'Dow Jones (daily closes)', 'Dow Jones (cierres diarios)'],
    ['VIX, volatilité du S&P 500 (clôtures quotidiennes)', 'VIX, S&P 500 volatility (daily closes)', 'VIX, volatilidad del S&P 500 (cierres diarios)'],
    ['Nikkei 225 (clôtures quotidiennes)', 'Nikkei 225 (daily closes)', 'Nikkei 225 (cierres diarios)'],
    ['Comparer', 'Compare', 'Comparar'],
    ['Comparer avec un autre actif', 'Compare with another asset', 'Comparar con otro activo'],
    ['Variation depuis le bord gauche de la vue. La courbe est remise à l’échelle pour partir du même point que l’actif principal.', 'Change since the left edge of the view. The line is rescaled to start from the same point as the main asset.', 'Variación desde el borde izquierdo de la vista. La curva se reescala para partir del mismo punto que el activo principal.'],
    ['Lignes : autres outils', 'Lines: more tools', 'Líneas: más herramientas'],
    ['Formes et texte : autres outils', 'Shapes and text: more tools', 'Formas y texto: más herramientas'],
    ['Mesures : autres outils', 'Measures: more tools', 'Medidas: más herramientas'],
    ['Positions : autres outils', 'Positions: more tools', 'Posiciones: más herramientas'],
    ['Vendre', 'Sell', 'Vender'],
    ['Acheter', 'Buy', 'Comprar'],
    ['Ordre rapide', 'Quick order', 'Orden rápida'],
    ['Écart achat / vente', 'Bid / ask spread', 'Diferencial compra / venta'],
    ['Clôtures quotidiennes', 'Daily closes', 'Cierres diarios'],
    ['Indice en clôtures quotidiennes : non négociable sur le compte démo. Choisis un ETF, par exemple SPY ou QQQ.', 'Index charted from daily closes: not tradable on the demo account. Pick an ETF such as SPY or QQQ.', 'Índice con cierres diarios: no negociable en la cuenta demo. Elige un ETF, por ejemplo SPY o QQQ.'],
    ['Connecte-toi pour passer un ordre.', 'Sign in to place an order.', 'Inicia sesión para enviar una orden.'],
    ['Ta session a expiré. Reconnecte-toi.', 'Your session has expired. Sign in again.', 'Tu sesión ha caducado. Vuelve a iniciar sesión.'],
    ['Le compte démo n’est pas configuré sur le serveur.', 'The demo account is not configured on the server.', 'La cuenta demo no está configurada en el servidor.'],
    ['Choisis une position ouverte à clôturer.', 'Choose an open position to close.', 'Elige una posición abierta para cerrar.'],
    ['Impossible de charger cette position.', 'Unable to load that position.', 'No se puede cargar esta posición.'],
    ['Cette position ouverte est introuvable.', 'That open position was not found.', 'No se encuentra esta posición abierta.'],
    ['L’ordre n’a pas pu être exécuté.', 'The order could not be executed.', 'La orden no se pudo ejecutar.'],
    ['Limite de requêtes de cotations atteinte. Réessaie dans une minute.', 'Quote request limit reached. Try again in a minute.', 'Límite de solicitudes de cotizaciones alcanzado. Inténtalo en un minuto.'],
    ['Le fournisseur de cotations ne connaît pas ce symbole.', 'The quote provider does not know this symbol.', 'El proveedor de cotizaciones no conoce este símbolo.'],
    ['Niveaux de sortie invalides : en long, le TP doit rester au-dessus du SL ; en short, en dessous', 'Invalid exit levels: on a long the TP must stay above the SL; on a short, below', 'Niveles de salida no válidos: en long, el TP debe quedar por encima del SL; en short, por debajo'],
    ['Footprint', 'Footprint', 'Footprint'],
    ['Footprint : achats et ventes par niveau de prix dans chaque bougie (cryptos)', 'Footprint: buys and sells per price level inside each candle (crypto)', 'Footprint: compras y ventas por nivel de precio en cada vela (criptos)'],
    ['Order flow · Footprint (achats × ventes par prix)', 'Order flow · Footprint (buys × sells per price)', 'Order flow · Footprint (compras × ventas por precio)'],
    ['Taille minimale d’une bulle en USD (0 = automatique)', 'Minimum bubble size in USD (0 = automatic)', 'Tamaño mínimo de una burbuja en USD (0 = automático)'],
    ['Fermer', 'Close', 'Cerrar'],
    ['Confirmer la fermeture', 'Confirm close', 'Confirmar el cierre'],
    ['Fermer cette position au prix du marché', 'Close this position at the market price', 'Cerrar esta posición al precio de mercado'],
    ['Ajouter un take profit : objectif de gain, à 1 % du cours, à glisser ensuite', 'Add a take profit: profit target, 1% from the price, then drag it', 'Añadir un take profit: objetivo de ganancia, a 1 % del precio, luego arrástralo'],
    ['Ajouter un stop loss : limite de perte, à 1 % du cours, à glisser ensuite', 'Add a stop loss: loss limit, 1% from the price, then drag it', 'Añadir un stop loss: límite de pérdida, a 1 % del precio, luego arrástralo'],
    ['Retirer le take profit', 'Remove the take profit', 'Quitar el take profit'],
    ['Retirer le stop loss', 'Remove the stop loss', 'Quitar el stop loss'],
    ['Entrée', 'Entry', 'Entrada'],
    ['Historique chargé à l’ouverture (minutes)', 'History loaded on opening (minutes)', 'Historial cargado al abrir (minutos)'],
    ['Palier de prix (0 = automatique)', 'Price step (0 = automatic)', 'Paso de precio (0 = automático)'],
    ['Surligner les déséquilibres', 'Highlight imbalances', 'Resaltar los desequilibrios'],
    ['Seuil de déséquilibre (×)', 'Imbalance threshold (×)', 'Umbral de desequilibrio (×)'],
    ['Encadrer le niveau le plus échangé (POC)', 'Outline the most traded level (POC)', 'Enmarcar el nivel más negociado (POC)'],
    ['Afficher delta et volume sous la bougie', 'Show delta and volume under the candle', 'Mostrar delta y volumen bajo la vela'],
    ['Opacité du fond des bougies', 'Candle background opacity', 'Opacidad del fondo de las velas'],
    ['Liquidations réelles (Binance et Bybit, contrats perpétuels)', 'Real liquidations (Binance and Bybit, perpetual contracts)', 'Liquidaciones reales (Binance y Bybit, contratos perpetuos)'],
    ['Options · GEX (panneau à côté du graphique, BTC et ETH)', 'Options · GEX (pane beside the chart, BTC and ETH)', 'Opciones · GEX (panel junto al gráfico, BTC y ETH)'],
    ['Volume profile par séance', 'Session volume profile', 'Perfil de volumen por sesión'],
    ['Sessions (Asie, Londres, New York)', 'Sessions (Asia, London, New York)', 'Sesiones (Asia, Londres, Nueva York)'],
    ['New York (sessions US)', 'New York (US sessions)', 'Nueva York (sesiones de EE. UU.)'],
    ['Options : flux, gamma et volatilité', 'Options: flow, gamma and volatility', 'Opciones: flujo, gamma y volatilidad'],
    ['Flux d’options en direct', 'Live option flow', 'Flujo de opciones en directo'],
    ['Volatilité implicite par échéance', 'Implied volatility by expiry', 'Volatilidad implícita por vencimiento'],
    ['DVOL sur 30 jours', 'DVOL over 30 days', 'DVOL en 30 días'],
    ['Prime minimale', 'Minimum premium', 'Prima mínima'],
    ['Take profit touché', 'Take profit hit', 'Take profit alcanzado'],
    ['Stop loss touché', 'Stop loss hit', 'Stop loss alcanzado'],
    ['Position liquidée', 'Position liquidated', 'Posición liquidada'],
    ['Position fermée', 'Position closed', 'Posición cerrada'],
    ['Sortie limite exécutée', 'Limit exit filled', 'Salida límite ejecutada'],
    ['Ratio gain / perte', 'Profit factor', 'Ratio ganancia / pérdida'],
    ['Gain moyen', 'Average win', 'Ganancia media'],
    ['Perte moyenne', 'Average loss', 'Pérdida media'],
    ['Espérance par trade', 'Expectancy per trade', 'Esperanza por operación'],
    ['Série gagnante max', 'Longest winning streak', 'Mayor racha ganadora'],
    ['Série perdante max', 'Longest losing streak', 'Mayor racha perdedora'],
    ['Order flow · Carte de liquidité (fenêtre séparée)', 'Order flow · Liquidity map (separate window)', 'Order flow · Mapa de liquidez (ventana separada)'],
    ['Carte de liquidité', 'Liquidity map', 'Mapa de liquidez'],
    ['Direct', 'Live', 'Directo'],
    ['Historique des transactions chargé pour les bulles (minutes)', 'Trade history loaded for the bubbles (minutes)', 'Historial de operaciones cargado para las burbujas (minutos)'],
    ['Durée affichée à l’ouverture (minutes)', 'Time shown on opening (minutes)', 'Duración mostrada al abrir (minutos)'],
    ['Profondeur enregistrée (± % du cours)', 'Recorded depth (± % of the price)', 'Profundidad registrada (± % del precio)'],
    ['Afficher le carnet actuel à droite', 'Show the current book on the right', 'Mostrar el libro actual a la derecha'],
    ['Afficher les liquidations réelles (Binance et Bybit)', 'Show real liquidations (Binance and Bybit)', 'Mostrar las liquidaciones reales (Binance y Bybit)'],
    ['Ajouter le carnet de Coinbase (paire en USD, carnet complet)', 'Add the Coinbase book (USD pair, full book)', 'Añadir el libro de Coinbase (par en USD, libro completo)'],
    ['Ajouter le carnet de Bybit (spot, 1 000 niveaux de chaque côté)', 'Add the Bybit book (spot, 1,000 levels per side)', 'Añadir el libro de Bybit (spot, 1000 niveles por lado)'],
    ['Afficher le profil de liquidité de la période', 'Show the liquidity profile of the period', 'Mostrar el perfil de liquidez del periodo'],
    ['Comptes actifs', 'Active accounts', 'Cuentas activas'],
    ['Comptes financés', 'Funded accounts', 'Cuentas financiadas'],
    ['Mes comptes', 'My accounts', 'Mis cuentas'],
    ['Tu n’as pas encore de compte prop firm.', 'You have no prop firm account yet.', 'Aún no tienes ninguna cuenta prop firm.'],
    ['Comptes terminés', 'Ended accounts', 'Cuentas terminadas'],
    ['Compte', 'Account', 'Cuenta'],
    ['Étape', 'Stage', 'Etapa'],
    ['Fin', 'End', 'Fin'],
    ['Aucun compte terminé.', 'No ended account.', 'Ninguna cuenta terminada.'],
    ['Financé', 'Funded', 'Financiada'],
    ['Valeur du compte', 'Account value', 'Valor de la cuenta'],
    ['Objectif', 'Target', 'Objetivo'],
    ['Trader ce compte', 'Trade this account', 'Operar esta cuenta'],
    ['Ferme tes positions avant un retrait', 'Close your positions before a withdrawal', 'Cierra tus posiciones antes de retirar'],
    ['Cinq comptes actifs au maximum.', 'Five active accounts at most.', 'Cinco cuentas activas como máximo.'],
    ['Les prop firms ne sont pas encore disponibles sur le serveur.', 'Prop firms are not available on the server yet.', 'Las prop firms aún no están disponibles en el servidor.'],
    ['Compte financé', 'Funded account', 'Cuenta financiada'],
    ['Compte prop firm perdu', 'Prop firm account lost', 'Cuenta prop firm perdida'],
    ['Classement de la semaine', 'Weekly ranking', 'Clasificación de la semana'],
    ['Classement affiché', 'Ranking shown', 'Clasificación mostrada'],
    ['P&L du compte démo de 100 000 $ sur 7 jours', 'P&L of the $100,000 demo account over 7 days', 'P&L de la cuenta demo de 100 000 $ en 7 días'],
    ['P&L des comptes prop firm financés sur 7 jours', 'P&L of funded prop firm accounts over 7 days', 'P&L de las cuentas prop firm financiadas en 7 días'],
    ['Aucun compte financé n’a encore tradé cette semaine.', 'No funded account has traded this week yet.', 'Ninguna cuenta financiada ha operado esta semana.'],
    ['Une simulation des règles d’une prop firm, sans argent réel.', 'A simulation of prop firm rules, with no real money.', 'Una simulación de las reglas de una prop firm, sin dinero real.'],
    ['Connecte-toi pour démarrer une évaluation.', 'Sign in to start an evaluation.', 'Inicia sesión para empezar una evaluación.'],
    ['Les comptes prop firm sont fermés : de 16 h 45 à 18 h, heure de New York, et le week-end.', 'Prop firm accounts are closed: from 4:45 PM to 6:00 PM New York time, and at the weekend.', 'Las cuentas prop firm están cerradas: de 16:45 a 18:00, hora de Nueva York, y el fin de semana.'],
    ['Comptes échoués', 'Failed accounts', 'Cuentas fallidas'],
    ['Total reçu en retraits', 'Total received in payouts', 'Total recibido en retiros'],
    ['Démarrer une évaluation', 'Start an evaluation', 'Empezar una evaluación'],
    ['Les règles', 'The rules', 'Las reglas'],
    ['Évaluation en une étape : atteindre l’objectif de gain sans toucher la limite de perte. Aucun nombre de jours minimum, aucune limite de temps.', 'One-step evaluation: reach the profit target without touching the loss limit. No minimum number of days, no time limit.', 'Evaluación en una etapa: alcanzar el objetivo de ganancia sin tocar el límite de pérdida. Sin mínimo de días ni límite de tiempo.'],
    ['Régularité : ta meilleure journée ne doit pas dépasser 40 % du gain total. Sinon, il faut continuer à trader.', 'Consistency: your best day may not exceed 40% of the total profit. Otherwise you have to keep trading.', 'Consistencia: tu mejor día no puede superar el 40 % de la ganancia total. Si no, hay que seguir operando.'],
    ['La limite de perte suit le plus haut solde de fin de journée, puis se bloque juste au-dessus du solde de départ. La toucher, même en cours de journée, termine le compte.', 'The loss limit trails the highest end-of-day balance, then locks just above the starting balance. Touching it, even during the day, ends the account.', 'El límite de pérdida sigue el saldo de cierre más alto y luego se bloquea justo por encima del saldo inicial. Tocarlo, incluso durante el día, termina la cuenta.'],
    ['Compte financé : même limite de perte, plus de règle de régularité.', 'Funded account: same loss limit, no consistency rule any more.', 'Cuenta financiada: mismo límite de pérdida, ya sin regla de consistencia.'],
    ['Retrait : après 5 journées à gain suffisant, tu retires la moitié des gains dans la limite du plafond, et tu en gardes 90 %. Après 5 retraits, le compte est terminé.', 'Payout: after 5 days with enough profit, you withdraw half of the profits up to the cap, and keep 90% of it. After 5 payouts, the account is complete.', 'Retiro: tras 5 días con ganancia suficiente, retiras la mitad de las ganancias hasta el tope y te quedas con el 90 %. Tras 5 retiros, la cuenta termina.'],
    ['Les positions sont fermées à 16 h 45, heure de New York. Le trading reprend à 18 h, du dimanche soir au vendredi.', 'Positions are closed at 4:45 PM New York time. Trading resumes at 6:00 PM, from Sunday evening to Friday.', 'Las posiciones se cierran a las 16:45, hora de Nueva York. Se reanuda a las 18:00, del domingo por la tarde al viernes.'],
    ['Règles reprises du plan LucidFlex de Lucid Trading et adaptées à la taille du compte. Simulation indépendante, sans lien avec Lucid Trading. Les limites de contrats et le plan de montée en taille ne sont pas simulés.', 'Rules taken from Lucid Trading’s LucidFlex plan and scaled to the account size. Independent simulation, not affiliated with Lucid Trading. Contract limits and the scaling plan are not simulated.', 'Reglas tomadas del plan LucidFlex de Lucid Trading y adaptadas al tamaño de la cuenta. Simulación independiente, sin relación con Lucid Trading. Los límites de contratos y el plan de escalado no se simulan.'],
    ['Résultat', 'Outcome', 'Resultado'],
    ['Total reçu', 'Total received', 'Total recibido'],
    ['Derniers retraits', 'Latest payouts', 'Últimos retiros'],
    ['Retrait', 'Payout', 'Retiro'],
    ['Part reçue', 'Share received', 'Parte recibida'],
    ['Aucun retrait pour le moment.', 'No payout yet.', 'Ningún retiro por ahora.'],
    ['Évaluation', 'Evaluation', 'Evaluación'],
    ['Limite de perte atteinte', 'Loss limit reached', 'Límite de pérdida alcanzado'],
    ['Limite de perte atteinte.', 'Loss limit reached.', 'Límite de pérdida alcanzado.'],
    ['Cinq retraits effectués', 'Five payouts completed', 'Cinco retiros realizados'],
    ['Cinq retraits effectués.', 'Five payouts completed.', 'Cinco retiros realizados.'],
    ['Compte prop firm terminé', 'Prop firm account complete', 'Cuenta prop firm terminada'],
    ['Pas assez de jours qualifiants depuis le dernier retrait', 'Not enough qualifying days since the last payout', 'No hay suficientes días válidos desde el último retiro'],
    ['Le cycle doit être en gain', 'The cycle must be in profit', 'El ciclo debe estar en ganancia'],
    ['Gain insuffisant pour le retrait minimum', 'Not enough profit for the minimum payout', 'Ganancia insuficiente para el retiro mínimo'],
    ['Entre la limite de perte et l’objectif', 'Between the loss limit and the target', 'Entre el límite de pérdida y el objetivo'],
    ['Limite de perte', 'Loss limit', 'Límite de pérdida'],
    ['Meilleure journée', 'Best day', 'Mejor día'],
    ['Part du gain total', 'Share of total profit', 'Parte de la ganancia total'],
    ['Part maximale', 'Maximum share', 'Parte máxima'],
    ['Jours qualifiants', 'Qualifying days', 'Días válidos'],
    ['Retrait disponible', 'Payout available', 'Retiro disponible'],
    ['Retraits effectués', 'Payouts completed', 'Retiros realizados'],
    ['Demander un retrait', 'Request a payout', 'Solicitar un retiro'],
    ['Objectif de gain', 'Profit target', 'Objetivo de ganancia'],
    ['Meilleure journée maximale', 'Maximum best day', 'Mejor día máximo'],
    ['Gain d’un jour qualifiant', 'Profit for a qualifying day', 'Ganancia de un día válido'],
    ['Retrait maximum', 'Maximum payout', 'Retiro máximo'],
    ['Part du trader', 'Trader’s share', 'Parte del trader'],
    ['Démarrer l’évaluation', 'Start the evaluation', 'Empezar la evaluación'],
    ['Valeur du portefeuille', 'Portfolio value', 'Valor de la cartera'],
    ['Liquidités disponibles', 'Available cash', 'Efectivo disponible'],
    ['Portefeuille', 'Portfolio', 'Cartera'],
    ['Liquidités', 'Cash', 'Efectivo'],
    ['P&L total', 'Total P&L', 'P&L total'],
    ['Actualisation horaire', 'Hourly refresh', 'Actualización cada hora'],
    ['Les cours et les ordres sont vérifiés chaque minute.', 'Prices and orders are checked every minute.', 'Los precios y las órdenes se comprueban cada minuto.'],
    ['Long (achat)', 'Long (buy)', 'Long (compra)'],
    ['Short (vente)', 'Short (sell)', 'Short (venta)'],
    ['Au marché', 'Market', 'A mercado'],
    ['Limite', 'Limit', 'Límite'],
    ['Symbole (action, ETF, indice, crypto, forex)', 'Symbol (stock, ETF, index, crypto, forex)', 'Símbolo (acción, ETF, índice, cripto, forex)'],
    ['Quantité (décimales acceptées)', 'Quantity (decimals allowed)', 'Cantidad (se aceptan decimales)'],
    ['Levier', 'Leverage', 'Apalancamiento'],
    ['Prix d’entrée estimé (dernier cours, USD)', 'Estimated entry price (last price, USD)', 'Precio de entrada estimado (último precio, USD)'],
    ['Prix d’entrée estimé · USD', 'Estimated entry price · USD', 'Precio de entrada estimado · USD'],
    ['Buy limit · prix maximum d’achat (USD)', 'Buy limit · maximum buy price (USD)', 'Buy limit · precio máximo de compra (USD)'],
    ['Sell limit · prix minimum de vente (USD)', 'Sell limit · minimum sell price (USD)', 'Sell limit · precio mínimo de venta (USD)'],
    ['Exposition', 'Exposure', 'Exposición'],
    ['Marge investie', 'Margin invested', 'Margen invertido'],
    ['Gain au TP', 'Profit at TP', 'Ganancia en TP'],
    ['Perte au SL', 'Loss at SL', 'Pérdida en SL'],
    ['Ratio risque / rendement', 'Risk / reward ratio', 'Ratio riesgo / beneficio'],
    ['TP du mauvais côté', 'TP on the wrong side', 'TP en el lado equivocado'],
    ['SL du mauvais côté', 'SL on the wrong side', 'SL en el lado equivocado'],
    ['Acheter au marché', 'Buy at market', 'Comprar a mercado'],
    ['Acheter au marché (long)', 'Buy at market (long)', 'Comprar a mercado (long)'],
    ['Vendre au marché (short)', 'Sell at market (short)', 'Vender a mercado (short)'],
    ['Placer le buy limit', 'Place buy limit', 'Colocar buy limit'],
    ['Placer le sell limit', 'Place sell limit', 'Colocar sell limit'],
    ['Long : tu gagnes si le cours monte. TP au-dessus de l’entrée, SL en dessous.', 'Long: you profit if the price rises. TP above the entry, SL below.', 'Long: ganas si el precio sube. TP por encima de la entrada, SL por debajo.'],
    ['Short : tu gagnes si le cours baisse. TP en dessous de l’entrée, SL au-dessus.', 'Short: you profit if the price falls. TP below the entry, SL above.', 'Short: ganas si el precio baja. TP por debajo de la entrada, SL por encima.'],
    ['Buy limit : l’ordre s’exécute quand le cours descend à ta limite ou en dessous. La marge est réservée en attendant.', 'Buy limit: the order fills when the price drops to your limit or below. The margin is reserved meanwhile.', 'Buy limit: la orden se ejecuta cuando el precio baja a tu límite o menos. El margen queda reservado mientras tanto.'],
    ['Sell limit : l’ordre ouvre un short quand le cours monte à ta limite ou au-dessus. La marge est réservée en attendant.', 'Sell limit: the order opens a short when the price rises to your limit or above. The margin is reserved meanwhile.', 'Sell limit: la orden abre un short cuando el precio sube a tu límite o más. El margen queda reservado mientras tanto.'],
    ['Ordres limite en attente', 'Pending limit orders', 'Órdenes límite pendientes'],
    ['Positions ouvertes', 'Open positions', 'Posiciones abiertas'],
    ['Aucune position ouverte.', 'No open positions.', 'Ninguna posición abierta.'],
    ['Derniers mouvements', 'Latest activity', 'Últimos movimientos'],
    ['Ton historique apparaîtra ici.', 'Your history will appear here.', 'Tu historial aparecerá aquí.'],
    ['Enregistrer TP / SL', 'Save TP / SL', 'Guardar TP / SL'],
    ['Enregistrer la sortie limite', 'Save limit exit', 'Guardar salida límite'],
    ['Laisser vide annule la sortie limite en attente.', 'Leave empty to cancel the pending limit exit.', 'Déjalo vacío para cancelar la salida límite pendiente.'],
    ['Fermer au marché', 'Close at market', 'Cerrar a mercado'],
    ['Annuler l’ordre', 'Cancel order', 'Cancelar orden'],
    ['Vendre à ce prix ou plus · USD', 'Sell at this price or higher · USD', 'Vender a este precio o más · USD'],
    ['Racheter à ce prix ou moins · USD', 'Buy back at this price or lower · USD', 'Recomprar a este precio o menos · USD'],
    ['Facultatif', 'Optional', 'Opcional'],
    ['Prix en USD', 'Price in USD', 'Precio en USD'],
    ['Fermer', 'Close', 'Cerrar'],
    ['Fermer le panneau', 'Close panel', 'Cerrar panel'],
    ['Vérification du cours et enregistrement…', 'Checking the price and saving…', 'Comprobando el precio y guardando…'],
    ['Niveaux TP / SL enregistrés.', 'TP / SL levels saved.', 'Niveles TP / SL guardados.'],
    ['Ouverture long', 'Long opened', 'Apertura long'],
    ['Clôture long', 'Long closed', 'Cierre long'],
    ['Ouverture short', 'Short opened', 'Apertura short'],
    ['Clôture short', 'Short closed', 'Cierre short'],
    ['Liquidation', 'Liquidation', 'Liquidación'],

    // History
    ['Historique des trades', 'Trade history', 'Historial de operaciones'],
    ['Courbe du capital', 'Equity curve', 'Curva de capital'],
    ['P&L par trade', 'P&L per trade', 'P&L por operación'],
    ['Trades clôturés', 'Closed trades', 'Operaciones cerradas'],
    ['Taux de réussite', 'Win rate', 'Tasa de acierto'],
    ['P&L réalisé', 'Realised P&L', 'P&L realizado'],
    ['Meilleur trade', 'Best trade', 'Mejor operación'],
    ['Pire trade', 'Worst trade', 'Peor operación'],
    ['Aucun trade clôturé pour le moment.', 'No closed trades yet.', 'Aún no hay operaciones cerradas.'],
    ['Connecte-toi pour voir l’historique de tes trades.', 'Sign in to see your trade history.', 'Inicia sesión para ver tu historial de operaciones.'],
    ['Symbole', 'Symbol', 'Símbolo'],
    ['Sens', 'Side', 'Sentido'],
    ['Quantité', 'Quantity', 'Cantidad'],
    ['Entrée', 'Entry', 'Entrada'],
    ['Sortie', 'Exit', 'Salida'],
    ['Investi (marge)', 'Invested (margin)', 'Invertido (margen)'],
    ['Rendement', 'Return', 'Rendimiento'],
    ['Ouverture', 'Open time', 'Apertura'],
    ['Clôture', 'Close time', 'Cierre'],
    ['Durée', 'Duration', 'Duración'],
    ['Issue', 'Outcome', 'Resultado'],
    ['Clôturé', 'Closed', 'Cerrado'],
    ['Liquidé', 'Liquidated', 'Liquidado'],
    ['Frais', 'Fees', 'Comisiones'],
    ['Frais payés', 'Fees paid', 'Comisiones pagadas'],
    ['Frais estimés (ouverture + clôture)', 'Estimated fees (open + close)', 'Comisiones estimadas (apertura + cierre)'],
    ['Une position vient d’être clôturée (take profit, stop loss ou liquidation).', 'A position was just closed (take profit, stop loss or liquidation).', 'Se acaba de cerrar una posición (take profit, stop loss o liquidación).'],
    ['Un ordre limite vient d’être exécuté.', 'A limit order was just filled.', 'Se acaba de ejecutar una orden límite.'],
    ['Réinitialiser le compte à 100 000 $','Reset the account to $100,000', 'Restablecer la cuenta a 100 000 $'],
    ['Mode replay : compte d’entraînement de 100 000 $, séparé de ton compte démo. Les ordres s’exécutent sur les bougies rejouées.', 'Replay mode: a $100,000 practice account, separate from your demo account. Orders fill on the replayed candles.', 'Modo replay: cuenta de práctica de 100 000 $, separada de tu cuenta demo. Las órdenes se ejecutan sobre las velas reproducidas.'],
    ['Compte démo', 'Demo account', 'Cuenta demo'],

    // Shared navigation, markets and dashboard
    ['Tableau de bord', 'Dashboard', 'Panel'],
    ['Les actifs disponibles sur Tradio. Clique sur une ligne pour ouvrir son graphique.', 'The assets available on Tradio. Click a row to open its chart.', 'Los activos disponibles en Tradio. Haz clic en una fila para abrir su gráfico.'],
    ['Plus fortes hausses · 24 h', 'Top gainers · 24 h', 'Mayores subidas · 24 h'],
    ['Plus fortes baisses · 24 h', 'Top losers · 24 h', 'Mayores bajadas · 24 h'],
    ['Chargement…', 'Loading…', 'Cargando…'],
    ['Rechercher un actif (ex. Bitcoin, AAPL, EUR/USD)', 'Search for an asset (e.g. Bitcoin, AAPL, EUR/USD)', 'Buscar un activo (p. ej. Bitcoin, AAPL, EUR/USD)'],
    ['Rechercher un actif', 'Search for an asset', 'Buscar un activo'],
    ['Actif', 'Asset', 'Activo'],
    ['Catégorie', 'Category', 'Categoría'],
    ['Prix', 'Price', 'Precio'],
    ['Variation 24 h', '24 h change', 'Variación 24 h'],
    ['Volume 24 h', '24 h volume', 'Volumen 24 h'],
    ['7 derniers jours', 'Last 7 days', 'Últimos 7 días'],
    ['Graphique', 'Chart', 'Gráfico'],
    ['Aucun actif ne correspond.', 'No matching asset.', 'Ningún activo coincide.'],
    ['Cotations indisponibles pour le moment.', 'Quotes are unavailable right now.', 'Cotizaciones no disponibles por el momento.'],
    ['Cryptos en temps réel', 'Crypto prices live', 'Criptos en tiempo real'],
    ['Les cryptos sont cotées en direct. Pour les actions, ETF, indices, forex et matières premières, le prix s’affiche sur le graphique de l’actif.', 'Crypto prices are live. For stocks, ETFs, indices, forex and commodities, the price is shown on the asset’s chart.', 'Las criptos se cotizan en directo. Para acciones, ETF, índices, forex y materias primas, el precio se muestra en el gráfico del activo.'],
    ['Ton compte démo en un coup d’œil.', 'Your demo account at a glance.', 'Tu cuenta demo de un vistazo.'],
    ['Connexion requise', 'Sign-in required', 'Inicio de sesión necesario'],
    ['Connecte-toi pour voir ton portefeuille, tes positions et tes statistiques.', 'Sign in to see your portfolio, positions and statistics.', 'Inicia sesión para ver tu cartera, tus posiciones y tus estadísticas.'],
    ['P&L latent', 'Unrealised P&L', 'P&L latente'],
    ['Cours', 'Price', 'Precio'],
    ['Derniers trades clôturés', 'Latest closed trades', 'Últimas operaciones cerradas'],
    ['La courbe apparaîtra après ton premier trade clôturé.', 'The curve will appear after your first closed trade.', 'La curva aparecerá tras tu primera operación cerrada.'],
    ['Impossible de charger ton portefeuille pour le moment.', 'Unable to load your portfolio right now.', 'No se puede cargar tu cartera por el momento.'],
    ['Portefeuille simulé', 'Paper portfolio', 'Cartera simulada'],
    ['Chargement du classement…', 'Loading leaderboard…', 'Cargando la clasificación…'],
    ['Aucun trader n’est encore classé.', 'No paper traders have ranked yet.', 'Aún no hay traders clasificados.'],
    ['Apprends à trader sans risquer ton argent.', 'Learn to trade without risking your money.', 'Aprende a operar sin arriesgar tu dinero.'],
    ['Mode replay', 'Replay mode', 'Modo replay'],
    ['Période du classement', 'Leaderboard period', 'Periodo de la clasificación'],
    ['Ouvrir le menu', 'Open menu', 'Abrir el menú'],
    ['Navigation principale', 'Main navigation', 'Navegación principal'],
    ['Créer un compte', 'Create an account', 'Crear una cuenta'],
    ['Tradio — trading simulé', 'Tradio — paper trading', 'Tradio — trading simulado'],
    ['Connecte-toi pour passer un ordre', 'Sign in to place an order', 'Inicia sesión para enviar una orden'],
    ['Les graphiques, les indicateurs et le replay sont libres d’accès. Pour ouvrir une position sur ton compte démo de 100 000 $, il te faut un compte gratuit.', 'Charts, indicators and replay are free to use. To open a position on your $100,000 demo account, you need a free account.', 'Los gráficos, los indicadores y el replay son de libre acceso. Para abrir una posición en tu cuenta demo de 100 000 $ necesitas una cuenta gratuita.'],
    ['Plus tard', 'Not now', 'Más tarde'],
    ['Mes indicateurs', 'My indicators', 'Mis indicadores'],
    ['Nouvel indicateur…', 'New indicator…', 'Nuevo indicador…'],
    ['Importer un fichier .js…', 'Import a .js file…', 'Importar un archivo .js…'],
    ['Nouvel indicateur', 'New indicator', 'Nuevo indicador'],
    ['Modifier l’indicateur', 'Edit indicator', 'Editar indicador'],
    ['Aide et exemples', 'Help and examples', 'Ayuda y ejemplos'],
    ['Exporter en .js', 'Export as .js', 'Exportar como .js'],
    ['Tester', 'Test', 'Probar'],
    ['Enregistrer', 'Save', 'Guardar'],
    ['Modifier le code', 'Edit code', 'Editar el código'],
    ['Test en cours…', 'Testing…', 'Probando…'],
    ['Vérification et enregistrement…', 'Checking and saving…', 'Comprobando y guardando…'],
    ['Indicateur enregistré.', 'Indicator saved.', 'Indicador guardado.'],
    ['Le code est vide.', 'The code is empty.', 'El código está vacío.'],
    ['erreur', 'error', 'error'],
    ['Charge d’abord un graphique pour tester l’indicateur.', 'Load a chart first to test the indicator.', 'Carga primero un gráfico para probar el indicador.'],
    ['Code JavaScript de l’indicateur', 'Indicator JavaScript code', 'Código JavaScript del indicador'],
    ['Connexion — Tradio', 'Sign in — Tradio', 'Iniciar sesión — Tradio'],
    ['Inscription — Tradio', 'Sign up — Tradio', 'Registro — Tradio'],
    ['Connexion impossible. Réessaie.', 'Unable to sign in. Please try again.', 'No se pudo iniciar sesión. Inténtalo de nuevo.'],
    ['Les mots de passe ne correspondent pas.', 'Passwords do not match.', 'Las contraseñas no coinciden.'],
    ['Création du compte…', 'Creating your account…', 'Creando la cuenta…'],
    ['Compte créé ! Vérifie ta boîte mail pour confirmer ton adresse.', 'Account created! Check your inbox to confirm your address.', '¡Cuenta creada! Revisa tu correo para confirmar tu dirección.'],
    ['Envoi de l’e-mail…', 'Sending email…', 'Enviando el correo…'],
    ['Si un compte correspond à cette adresse, un lien de réinitialisation est envoyé.', 'If an account matches this address, a reset link is sent.', 'Si una cuenta coincide con esta dirección, se envía un enlace de restablecimiento.'],
    ['Envoi impossible pour le moment. Réessaie plus tard.', 'Unable to send right now. Please try again later.', 'No se puede enviar por ahora. Inténtalo más tarde.'],
    ['À propos — Tradio', 'About — Tradio', 'Acerca de — Tradio'],
    ['Tradio est une plateforme de trading simulé.', 'Tradio is a paper trading platform.', 'Tradio es una plataforma de trading simulado.'],
    ['Ce que fait Tradio', 'What Tradio does', 'Qué hace Tradio'],
    ['Tu reçois un compte démo de 100 000 $ virtuels pour t’entraîner sur des actions, des indices, des cryptos, du forex et des matières premières, avec de vrais cours de marché.', 'You get a $100,000 virtual demo account to practise on stocks, indices, crypto, forex and commodities, with real market prices.', 'Recibes una cuenta demo de 100 000 $ virtuales para practicar con acciones, índices, criptos, forex y materias primas, con precios reales de mercado.'],
    ['Ce que Tradio n’est pas', 'What Tradio is not', 'Lo que Tradio no es'],
    ['Aucun argent réel n’est en jeu. Tradio n’est ni un courtier ni un service de conseil financier, et les résultats obtenus en simulation ne garantissent rien en conditions réelles.', 'No real money is involved. Tradio is neither a broker nor a financial advice service, and simulated results guarantee nothing in real conditions.', 'No hay dinero real en juego. Tradio no es un bróker ni un servicio de asesoramiento financiero, y los resultados simulados no garantizan nada en condiciones reales.'],
    ['Modèles', 'Templates', 'Plantillas'],
    ['Aucun modèle enregistré.', 'No saved template.', 'Ninguna plantilla guardada.'],
    ['Enregistrer la mise en page actuelle…', 'Save the current layout…', 'Guardar el diseño actual…'],
    ['Bougies', 'Candles', 'Velas'],
    ['Bougies creuses', 'Hollow candles', 'Velas huecas'],
    ['Barres', 'Bars', 'Barras'],
    ['Ligne', 'Line', 'Línea'],
    ['Aire', 'Area', 'Área'],
    ['Type de graphique', 'Chart type', 'Tipo de gráfico'],
    ['Outils de dessin (double-clic sur un outil pour le régler)', 'Drawing tools (double-click a tool to configure it)', 'Herramientas de dibujo (doble clic en una herramienta para configurarla)'],
    ['Tu explores en visiteur : graphiques, indicateurs et replay sont libres.', 'You are browsing as a guest: charts, indicators and replay are free to use.', 'Estás explorando como invitado: gráficos, indicadores y replay son libres.'],
    ['pour passer des ordres sur ton compte démo.', 'to place orders on your demo account.', 'para enviar órdenes en tu cuenta demo.'],
    // Position size, partial close and automatic stops
    ['Risque par trade · % du compte', 'Risk per trade · % of account', 'Riesgo por operación · % de la cuenta'],
    ['Calculer la quantité', 'Compute the quantity', 'Calcular la cantidad'],
    ['Calcule la quantité pour que la perte au stop loss soit égale à ce risque', 'Computes the quantity so that the loss at the stop loss equals this risk', 'Calcula la cantidad para que la pérdida en el stop loss sea igual a este riesgo'],
    ['Cours indisponible : impossible de calculer la quantité.', 'Price unavailable: the quantity cannot be computed.', 'Precio no disponible: no se puede calcular la cantidad.'],
    ['Saisis d’abord un stop loss : la quantité dépend de la distance jusqu’au stop.', 'Enter a stop loss first: the quantity depends on the distance to the stop.', 'Introduce primero un stop loss: la cantidad depende de la distancia hasta el stop.'],
    ['Le stop loss doit être sous l’entrée en long, au-dessus en short.', 'The stop loss must be below the entry for a long, above it for a short.', 'El stop loss debe estar por debajo de la entrada en largo y por encima en corto.'],
    ['Saisis un risque entre 0,01 et 100 %.', 'Enter a risk between 0.01 and 100%.', 'Introduce un riesgo entre 0,01 y 100 %.'],
    ['Liquidités insuffisantes pour ouvrir cette position.', 'Not enough cash to open this position.', 'Liquidez insuficiente para abrir esta posición.'],
    ['Stop suiveur · distance en USD', 'Trailing stop · distance in USD', 'Stop dinámico · distancia en USD'],
    ['Point mort quand le cours atteint · USD', 'Break-even when the price reaches · USD', 'Punto de equilibrio cuando el precio alcanza · USD'],
    ['Enregistrer le stop automatique', 'Save the automatic stop', 'Guardar el stop automático'],
    ['Le stop suit le cours à cette distance sans jamais reculer. Au seuil de point mort, il passe au prix d’entrée. Laisser vide désactive.', 'The stop follows the price at this distance and never moves back. At the break-even level, it moves to the entry price. Leave empty to turn it off.', 'El stop sigue al precio a esta distancia sin retroceder nunca. En el nivel de punto de equilibrio, pasa al precio de entrada. Déjalo vacío para desactivarlo.'],
    ['Stop automatique enregistré.', 'Automatic stop saved.', 'Stop automático guardado.'],
    ['Stop automatique désactivé.', 'Automatic stop turned off.', 'Stop automático desactivado.'],
    ['Clôture partielle', 'Partial close', 'Cierre parcial'],
    ['Fermer cette part de la position au marché', 'Close this share of the position at market', 'Cerrar esta parte de la posición a mercado'],
    ['Réglage du stop invalide', 'Invalid stop setting', 'Ajuste del stop no válido'],
    ['Distance du stop suiveur trop grande', 'Trailing stop distance too large', 'Distancia del stop dinámico demasiado grande'],
    ['Le seuil de point mort doit être du côté gagnant de l’entrée', 'The break-even level must be on the winning side of the entry', 'El nivel de punto de equilibrio debe estar en el lado ganador de la entrada'],
    ['Position trop petite pour une clôture partielle', 'Position too small for a partial close', 'Posición demasiado pequeña para un cierre parcial'],
    ['Choisis une part à clôturer entre 1 et 100 %.', 'Choose a share to close between 1 and 100%.', 'Elige una parte a cerrar entre el 1 y el 100 %.'],
    // Page titles and market labels
    ['Marchés — Tradio', 'Markets — Tradio', 'Mercados — Tradio'],
    ['Tableau de bord — Tradio', 'Dashboard — Tradio', 'Panel — Tradio'],
    ['Graphiques — Tradio', 'Charts — Tradio', 'Gráficos — Tradio'],
    ['Mon profil — Tradio', 'My profile — Tradio', 'Mi perfil — Tradio'],
    ['Mot de passe oublié — Tradio', 'Forgot password — Tradio', 'Contraseña olvidada — Tradio'],
    ['Réinitialiser le mot de passe — Tradio', 'Reset password — Tradio', 'Restablecer la contraseña — Tradio'],
    ['Écrire un indicateur — Tradio', 'Write an indicator — Tradio', 'Escribir un indicador — Tradio'],
    ['S&P 500 · indice', 'S&P 500 · index', 'S&P 500 · índice'],
    ['Nasdaq 100 · indice', 'Nasdaq 100 · index', 'Nasdaq 100 · índice'],
    ['Dow Jones · indice', 'Dow Jones · index', 'Dow Jones · índice'],
    ['Nikkei 225 · indice', 'Nikkei 225 · index', 'Nikkei 225 · índice'],
    ['VIX · volatilité', 'VIX · volatility', 'VIX · volatilidad'],
    ['Or · once', 'Gold · ounce', 'Oro · onza'],
    ['Euro / Dollar · forex', 'Euro / Dollar · forex', 'Euro / Dólar · forex'],
    // Dialogs and server messages
    ['Sortie limite annulée.', 'Limit exit cancelled.', 'Salida límite cancelada.'],
    ['Ordre limite annulé; la marge réservée est libérée.', 'Limit order cancelled; the reserved margin is released.', 'Orden límite cancelada; el margen reservado queda liberado.'],
    ['La transaction simulée a échoué.', 'The simulated trade failed.', 'La operación simulada ha fallado.'],
    ['Aucun gain à retirer', 'No profit to withdraw', 'No hay ganancias que retirar'],
    ['Ce compte prop firm n’est plus actif', 'This prop firm account is no longer active', 'Esta cuenta prop firm ya no está activa'],
    ['Cinq comptes prop firm actifs au maximum', 'Five active prop firm accounts at most', 'Cinco cuentas prop firm activas como máximo'],
    ['Compte prop firm introuvable', 'Prop firm account not found', 'Cuenta prop firm no encontrada'],
    ['Offre prop firm introuvable', 'Prop firm plan not found', 'Oferta prop firm no encontrada'],
    ['Ferme tes positions et annule tes ordres avant un retrait', 'Close your positions and cancel your orders before a payout', 'Cierra tus posiciones y cancela tus órdenes antes de un retiro'],
    ['Les comptes prop firm sont fermés de 16 h 45 à 18 h (heure de New York) et le week-end', 'Prop firm accounts are closed from 4:45 PM to 6:00 PM (New York time) and on weekends', 'Las cuentas prop firm están cerradas de 16:45 a 18:00 (hora de Nueva York) y el fin de semana'],
    ['Seul un compte financé actif permet un retrait', 'Only an active funded account can request a payout', 'Solo una cuenta financiada activa permite un retiro'],
    ['Liquidités virtuelles insuffisantes', 'Not enough virtual cash', 'Liquidez virtual insuficiente'],
    ['Liquidités virtuelles insuffisantes (marge + frais)', 'Not enough virtual cash (margin + fees)', 'Liquidez virtual insuficiente (margen + comisiones)'],
    ['La marge doit être d’au moins un centime', 'The margin must be at least one cent', 'El margen debe ser de al menos un céntimo'],
    ['Ordre simulé invalide', 'Invalid simulated order', 'Orden simulada no válida'],
    ['Position ouverte introuvable', 'Open position not found', 'Posición abierta no encontrada'],
    ['Clôture invalide', 'Invalid close', 'Cierre no válido'],
    ['Niveaux de sortie invalides : en long, TP au-dessus et SL en dessous de l’entrée ; en short, l’inverse', 'Invalid exit levels: for a long, TP above and SL below the entry; for a short, the opposite', 'Niveles de salida no válidos: en largo, TP por encima y SL por debajo de la entrada; en corto, al revés'],
    ['Remettre le compte d’entraînement du replay à 100 000 $ ?', 'Reset the replay practice account to $100,000?', '¿Restablecer la cuenta de práctica del replay a 100 000 $?'],
    ['Réinitialiser le compte démo ? Toutes les positions, tous les ordres et tout l’historique seront supprimés définitivement, et le solde reviendra à 100 000 $.', 'Reset the demo account? All positions, orders and history will be permanently deleted, and the balance will return to $100,000.', '¿Restablecer la cuenta demo? Todas las posiciones, las órdenes y el historial se eliminarán definitivamente, y el saldo volverá a 100 000 $.'],
    ['Supprimer définitivement cet indicateur ?', 'Permanently delete this indicator?', '¿Eliminar definitivamente este indicador?'],
    ['Supprimer définitivement ton compte ? Cette action est irréversible.', 'Permanently delete your account? This cannot be undone.', '¿Eliminar definitivamente tu cuenta? Esta acción es irreversible.'],
    ['Supprimer ta photo de profil ?', 'Delete your profile picture?', '¿Eliminar tu foto de perfil?'],
    ['Le mode clair est activé sur Tradio.', 'Light mode is on.', 'El modo claro está activado.'],
    ['Le mode sombre est activé sur Tradio.', 'Dark mode is on.', 'El modo oscuro está activado.'],
    ['Impossible d’enregistrer le thème choisi.', 'The theme could not be saved.', 'No se ha podido guardar el tema.'],
    ['Choisis une image PNG, JPEG ou WebP de moins de 5 Mo.', 'Choose a PNG, JPEG or WebP image under 5 MB.', 'Elige una imagen PNG, JPEG o WebP de menos de 5 MB.'],
    ['Le nom doit contenir 3 à 24 lettres, chiffres ou tirets bas.', 'The name must have 3 to 24 letters, digits or underscores.', 'El nombre debe tener de 3 a 24 letras, cifras o guiones bajos.'],
    ['Profil mis à jour.', 'Profile updated.', 'Perfil actualizado.'],
    ['Ce nom d’utilisateur est déjà pris.', 'This username is already taken.', 'Este nombre de usuario ya está en uso.'],
    ['Impossible d’enregistrer le profil. Réessaie.', 'The profile could not be saved. Try again.', 'No se ha podido guardar el perfil. Inténtalo de nuevo.'],
    ['Aucune adresse e-mail n’est associée à ce compte.', 'No email address is linked to this account.', 'No hay ningún correo asociado a esta cuenta.'],
    ['Lien envoyé. Consulte ta boîte e-mail pour vérifier ton adresse et choisir un nouveau mot de passe.', 'Link sent. Check your inbox to verify your address and choose a new password.', 'Enlace enviado. Revisa tu correo para verificar tu dirección y elegir una nueva contraseña.'],
    ['Impossible d’envoyer le lien. Réessaie.', 'The link could not be sent. Try again.', 'No se ha podido enviar el enlace. Inténtalo de nuevo.'],
    ['Impossible de te déconnecter. Réessaie.', 'Could not sign you out. Try again.', 'No se ha podido cerrar la sesión. Inténtalo de nuevo.'],
    ['Ton compte a été supprimé, mais la session locale n’a pas pu être effacée. Ferme cette page.', 'Your account was deleted, but the local session could not be cleared. Close this page.', 'Tu cuenta se ha eliminado, pero no se ha podido borrar la sesión local. Cierra esta página.'],
    ['Impossible de supprimer le compte. Réessaie.', 'The account could not be deleted. Try again.', 'No se ha podido eliminar la cuenta. Inténtalo de nuevo.'],
    ['Photo de profil supprimée.', 'Profile picture deleted.', 'Foto de perfil eliminada.'],
    ['Impossible de supprimer la photo de profil. Réessaie.', 'The profile picture could not be deleted. Try again.', 'No se ha podido eliminar la foto de perfil. Inténtalo de nuevo.'],
    ['Le lien de vérification est invalide ou a expiré.', 'The verification link is invalid or has expired.', 'El enlace de verificación no es válido o ha caducado.'],
    ['Mot de passe modifié avec succès.', 'Password changed.', 'Contraseña modificada.'],
    ['Impossible de modifier le mot de passe. Réessaie.', 'The password could not be changed. Try again.', 'No se ha podido cambiar la contraseña. Inténtalo de nuevo.'],
    ['Nom du modèle :', 'Template name:', 'Nombre de la plantilla:'],
    ['Chargement de l’historique…', 'Loading history…', 'Cargando el historial…'],
    ['Les bougies en secondes n’existent que pour les cryptos : retour à 1 minute.', 'Candles in seconds only exist for cryptos: back to 1 minute.', 'Las velas en segundos solo existen para las criptos: vuelta a 1 minuto.'],
    // Bubbles of large orders, order book pane, footprint text
    ['Order flow · Bulles des gros ordres sur le graphique (cryptos)', 'Order flow · Large order bubbles on the chart (crypto)', 'Order flow · Burbujas de órdenes grandes en el gráfico (criptos)'],
    ['Très gros ordre en USD (bulle cerclée, 0 = aucun)', 'Very large order in USD (ringed bubble, 0 = none)', 'Orden muy grande en USD (burbuja con anillo, 0 = ninguna)'],
    ['Taille minimale d’un ordre en USD (0 = automatique)', 'Minimum order size in USD (0 = automatic)', 'Tamaño mínimo de una orden en USD (0 = automático)'],
    ['Nombre de bulles en mode automatique', 'Number of bubbles in automatic mode', 'Número de burbujas en modo automático'],
    ['Historique des transactions chargé (minutes)', 'Trade history loaded (minutes)', 'Historial de transacciones cargado (minutos)'],
    ['Taille des bulles (%)', 'Bubble size (%)', 'Tamaño de las burbujas (%)'],
    ['Afficher le montant dans les grosses bulles', 'Show the amount inside large bubbles', 'Mostrar el importe en las burbujas grandes'],
    ['Order flow · Carnet d’ordres (panneau à côté du graphique, cryptos)', 'Order flow · Order book (pane beside the chart, crypto)', 'Order flow · Libro de órdenes (panel junto al gráfico, criptos)'],
    ['Niveaux affichés de chaque côté', 'Levels shown on each side', 'Niveles mostrados de cada lado'],
    ['Unité des tailles', 'Size unit', 'Unidad de los tamaños'],
    ['Dollars', 'Dollars', 'Dólares'],
    ['Quantité de l’actif', 'Asset quantity', 'Cantidad del activo'],
    ['Ordres d’achat', 'Buy orders', 'Órdenes de compra'],
    ['Ordres de vente', 'Sell orders', 'Órdenes de venta'],
    ['Masquer le carnet d’ordres', 'Hide the order book', 'Ocultar el libro de órdenes'],
    ['Carnet d’ordres', 'Order book', 'Libro de órdenes'],
    ['Taille', 'Size', 'Tamaño'],
    ['Cumul', 'Total', 'Acumulado'],
    ['Tracer le POC des bougies affichées (ligne)', 'Draw the POC of the candles on screen (line)', 'Trazar el POC de las velas en pantalla (línea)'],
    ['Taille du texte en pixels (0 = automatique)', 'Text size in pixels (0 = automatic)', 'Tamaño del texto en píxeles (0 = automático)'],
    ['Utiliser une couleur de texte personnalisée', 'Use a custom text colour', 'Usar un color de texto personalizado'],
    ['Couleur du texte', 'Text colour', 'Color del texto'],
    ['Largeur du panneau (px)', 'Pane width (px)', 'Ancho del panel (px)'],
    // Order flow tools, quick orders, shortcuts and workspaces
    ['Adapter les seuils à chaque crypto (ils sont réglés pour le Bitcoin)', 'Adapt the thresholds to each crypto (they are set for Bitcoin)', 'Adaptar los umbrales a cada cripto (están ajustados para Bitcoin)'],
    ['Son quand un très gros ordre passe', 'Sound when a very large order trades', 'Sonido cuando pasa una orden muy grande'],
    ['Afficher les dernières grosses transactions sous le carnet', 'Show the latest large trades under the book', 'Mostrar las últimas operaciones grandes bajo el libro'],
    ['Gros mur : taille par rapport au niveau habituel (0 = aucun)', 'Big wall: size compared with the usual level (0 = none)', 'Muro grande: tamaño frente al nivel habitual (0 = ninguno)'],
    ['Clic sur un niveau : proposer un ordre limite', 'Click on a level: offer a limit order', 'Clic en un nivel: proponer una orden límite'],
    ['Afficher en bulles, comme les gros ordres', 'Show as bubbles, like large orders', 'Mostrar como burbujas, como las órdenes grandes'],
    ['Order flow · Tableau par bougie (volume, delta, delta max / min)', 'Order flow · Per-candle table (volume, delta, max / min delta)', 'Order flow · Tabla por vela (volumen, delta, delta máx / mín)'],
    ['Tableau par bougie', 'Per-candle table', 'Tabla por vela'],
    ['Taille du texte (px)', 'Text size (px)', 'Tamaño del texto (px)'],
    ['Delta positif', 'Positive delta', 'Delta positivo'],
    ['Delta négatif', 'Negative delta', 'Delta negativo'],
    ['POC et zone de valeur en cours de séance', 'Developing POC and value area', 'POC y área de valor en desarrollo'],
    ['POC / VA en cours', 'Developing POC / VA', 'POC / VA en desarrollo'],
    ['Haut et bas de la zone de valeur', 'Value area high and low', 'Máximo y mínimo del área de valor'],
    ['Ouvrir dans une fenêtre séparée', 'Open in a separate window', 'Abrir en una ventana aparte'],
    ['Espaces de travail prêts à l’emploi', 'Ready-made workspaces', 'Espacios de trabajo listos'],
    ['Mes modèles', 'My templates', 'Mis plantillas'],
    ['Scalping · 15 s, footprint, carnet, bulles', 'Scalping · 15 s, footprint, book, bubbles', 'Scalping · 15 s, footprint, libro, burbujas'],
    ['Intraday · 5 min, VWAP, niveaux, zone de valeur', 'Intraday · 5 min, VWAP, levels, value area', 'Intradía · 5 min, VWAP, niveles, área de valor'],
    ['Swing · 4 h, profil de volume, moyennes', 'Swing · 4 h, volume profile, averages', 'Swing · 4 h, perfil de volumen, medias'],
    ['Change l’unité de temps et les indicateurs affichés', 'Changes the time unit and the indicators shown', 'Cambia la unidad de tiempo y los indicadores mostrados'],
    ['1 clic', '1 click', '1 clic'],
    ['Ordre en un clic : Vendre et Acheter envoient l’ordre au marché sans ouvrir le ticket, avec la quantité et le levier du ticket', 'One-click orders: Sell and Buy send a market order without opening the ticket, with the ticket’s quantity and leverage', 'Órdenes en un clic: Vender y Comprar envían la orden a mercado sin abrir el ticket, con la cantidad y el apalancamiento del ticket'],
    ['Inverser la position sur cet actif', 'Reverse the position on this asset', 'Invertir la posición en este activo'],
    ['Clôturer toutes les positions du compte', 'Close every position of the account', 'Cerrar todas las posiciones de la cuenta'],
    ['Ordre exécuté', 'Order filled', 'Orden ejecutada'],
    ['Ordre refusé', 'Order rejected', 'Orden rechazada'],
    ['Aucune position ouverte', 'No open position', 'Ninguna posición abierta'],
    ['Il n’y a rien à clôturer sur ce compte.', 'There is nothing to close on this account.', 'No hay nada que cerrar en esta cuenta.'],
    ['Positions clôturées', 'Positions closed', 'Posiciones cerradas'],
    ['Clôture incomplète', 'Incomplete close', 'Cierre incompleto'],
    ['Aucune position sur cet actif', 'No position on this asset', 'Ninguna posición en este activo'],
    ['Il n’y a rien à inverser.', 'There is nothing to reverse.', 'No hay nada que invertir.'],
    ['Aide et raccourcis clavier', 'Help and keyboard shortcuts', 'Ayuda y atajos de teclado'],
    ['Clôturer toutes les positions', 'Close every position', 'Cerrar todas las posiciones'],
    ['Inverser la position', 'Reverse the position', 'Invertir la posición'],
    ['Unité de temps supérieure', 'Longer time unit', 'Unidad de tiempo superior'],
    ['Unité de temps inférieure', 'Shorter time unit', 'Unidad de tiempo inferior'],
    ['Plein écran épuré', 'Clean full screen', 'Pantalla completa limpia'],
    ['Maj + F', 'Shift + F', 'Mayús + F'],
    ['Rétablir les raccourcis par défaut', 'Restore the default shortcuts', 'Restablecer los atajos por defecto'],
    ['Cliquer puis appuyer sur la nouvelle touche (Échap : annuler, Suppr : aucun raccourci)', 'Click, then press the new key (Esc: cancel, Del: no shortcut)', 'Haz clic y pulsa la nueva tecla (Esc: cancelar, Supr: sin atajo)'],
    ['Couleurs de la carte', 'Map colours', 'Colores del mapa'],
    ['Bleu, orange, blanc (habituel en order flow)', 'Blue, orange, white (usual in order flow)', 'Azul, naranja, blanco (habitual en order flow)'],
    ['Violet, orange, jaune', 'Purple, orange, yellow', 'Violeta, naranja, amarillo'],
    ['Niveaux de gris', 'Greyscale', 'Escala de grises'],
    // Compact chart page and clean full screen
    ['Actions du graphique', 'Chart actions', 'Acciones del gráfico'],
    ['Aide', 'Help', 'Ayuda'],
    ['Plein écran', 'Full screen', 'Pantalla completa'],
    ['Plein écran épuré (Maj + F)', 'Clean full screen (Shift + F)', 'Pantalla completa limpia (Mayús + F)'],
    ['Quitter le plein écran (Maj + F)', 'Leave full screen (Shift + F)', 'Salir de pantalla completa (Mayús + F)'],
    ['Quitter', 'Leave', 'Cerrar vista'],
    ['Barre d’outils', 'Toolbar', 'Barra de herramientas'],
    ['Dessins', 'Drawings', 'Dibujos'],
    ['Infos', 'Info', 'Info'],
    ['Achat / vente', 'Buy / sell', 'Compra / venta'],
    ['Plus d’options', 'More options', 'Más opciones'],
    ['Bulles gros ordres', 'Big order bubbles', 'Burbujas de órdenes grandes'],
    ['Liquidations', 'Liquidations', 'Liquidaciones'],
    ['Financement', 'Funding', 'Financiación'],
    ['Niveaux auto', 'Auto levels', 'Niveles auto'],
    ['Sessions', 'Sessions', 'Sesiones'],
    // Market profile (TPO)
    ['Début de la séance (heure de New York)', 'Session start (New York time)', 'Inicio de la sesión (hora de Nueva York)'],
    ['Minuit', 'Midnight', 'Medianoche'],
    ['9 h 30 (ouverture de Wall Street)', '9:30 am (Wall Street open)', '9:30 (apertura de Wall Street)'],
    ['18 h (ouverture des futures)', '6 pm (futures open)', '18:00 (apertura de los futuros)'],
    ['Value area (%)', 'Value area (%)', 'Área de valor (%)'],
    ['Reporter POC, VAH et VAL sur la séance suivante', 'Carry POC, VAH and VAL over to the next session', 'Trasladar POC, VAH y VAL a la sesión siguiente'],
    ['Durée d’une lettre', 'Length of one letter', 'Duración de una letra'],
    ['30 minutes', '30 minutes', '30 minutos'],
    ['1 heure', '1 hour', '1 hora'],
    ['Niveaux de prix par séance', 'Price levels per session', 'Niveles de precio por sesión'],
    ['Largeur maximale (% de la séance)', 'Maximum width (% of the session)', 'Ancho máximo (% de la sesión)'],
    ['Lettres hors value area', 'Letters outside the value area', 'Letras fuera del área de valor'],
    ['Lettres de la value area', 'Letters inside the value area', 'Letras del área de valor'],
    ['POC (niveau le plus fréquenté)', 'POC (most visited level)', 'POC (nivel más visitado)'],
    ['Surligner les single prints', 'Highlight single prints', 'Resaltar los single prints'],
    ['Afficher l’initial balance (1re heure) et l’ouverture', 'Show the initial balance (first hour) and the open', 'Mostrar el initial balance (1.ª hora) y la apertura'],
    ['Initial balance et ouverture', 'Initial balance and open', 'Initial balance y apertura'],
    // Order flow panes, automatic levels and channels
    ['Order flow · Déséquilibres empilés (zones, cryptos)', 'Order flow · Stacked imbalances (zones, crypto)', 'Order flow · Desequilibrios apilados (zonas, criptos)'],
    ['Déséquilibres empilés', 'Stacked imbalances', 'Desequilibrios apilados'],
    ['Déséquilibres à la suite pour former une zone', 'Consecutive imbalances needed to form a zone', 'Desequilibrios seguidos para formar una zona'],
    ['Volume minimal d’une ligne (% d’une ligne moyenne)', 'Minimum volume of a row (% of an average row)', 'Volumen mínimo de una línea (% de una línea media)'],
    ['Fin de la zone', 'End of the zone', 'Fin de la zona'],
    ['Au premier retour du prix', 'When the price first comes back', 'Con el primer regreso del precio'],
    ['Quand une bougie clôture au-delà', 'When a candle closes beyond it', 'Cuando una vela cierra más allá'],
    ['Garder la trace des zones terminées', 'Keep a trace of ended zones', 'Mantener el rastro de las zonas terminadas'],
    ['Acheteurs dominants', 'Buyers dominant', 'Compradores dominantes'],
    ['Vendeurs dominants', 'Sellers dominant', 'Vendedores dominantes'],
    ['Order flow · Absorption (cryptos)', 'Order flow · Absorption (crypto)', 'Order flow · Absorción (criptos)'],
    ['Absorption', 'Absorption', 'Absorción'],
    ['Volume du niveau : fois le plus gros niveau habituel', 'Volume of the level: times the usual largest level', 'Volumen del nivel: veces el mayor nivel habitual'],
    ['Bougies servant de référence', 'Candles used as reference', 'Velas usadas como referencia'],
    ['Bougies suivantes qui doivent tenir le niveau', 'Following candles that must hold the level', 'Velas siguientes que deben mantener el nivel'],
    ['Afficher le montant absorbé', 'Show the absorbed amount', 'Mostrar el importe absorbido'],
    ['Ventes absorbées', 'Absorbed sells', 'Ventas absorbidas'],
    ['Achats absorbés', 'Absorbed buys', 'Compras absorbidas'],
    ['Order flow · Enchères non terminées (cryptos)', 'Order flow · Unfinished auctions (crypto)', 'Order flow · Subastas no terminadas (criptos)'],
    ['Enchères non terminées', 'Unfinished auctions', 'Subastas no terminadas'],
    ['Volume minimal de chaque côté à l’extrême (% d’une ligne moyenne)', 'Minimum volume on each side at the extreme (% of an average row)', 'Volumen mínimo de cada lado en el extremo (% de una línea media)'],
    ['Plus haut non terminé', 'Unfinished high', 'Máximo no terminado'],
    ['Plus bas non terminé', 'Unfinished low', 'Mínimo no terminado'],
    ['POC jamais retestés des séances passées', 'Naked POCs of past sessions', 'POC nunca retesteados de sesiones pasadas'],
    ['POC non retestés', 'Naked POCs', 'POC no retesteados'],
    ['Séances passées prises en compte', 'Past sessions taken into account', 'Sesiones pasadas tenidas en cuenta'],
    ['Garder la trace des POC déjà retestés', 'Keep a trace of POCs already retested', 'Mantener el rastro de los POC ya retesteados'],
    ['Order flow · CVD comptant et perpétuels (cryptos)', 'Order flow · Spot and perpetual CVD (crypto)', 'Order flow · CVD al contado y perpetuos (criptos)'],
    ['CVD comptant / perpétuels', 'Spot / perpetual CVD', 'CVD contado / perpetuos'],
    ['Une par courbe (compare les formes)', 'One per curve (compares shapes)', 'Una por curva (compara las formas)'],
    ['La même (compare les tailles)', 'The same (compares sizes)', 'La misma (compara los tamaños)'],
    ['Comptant (Binance)', 'Spot (Binance)', 'Contado (Binance)'],
    ['Perpétuels (Binance)', 'Perpetuals (Binance)', 'Perpetuos (Binance)'],
    ['Échelle', 'Scale', 'Escala'],
    ['Order flow · Delta par bougie (cryptos)', 'Order flow · Delta per candle (crypto)', 'Order flow · Delta por vela (criptos)'],
    ['Order flow · Delta cumulé, CVD (cryptos)', 'Order flow · Cumulative delta, CVD (crypto)', 'Order flow · Delta acumulado, CVD (criptos)'],
    ['Order flow · Open interest (futures Binance)', 'Order flow · Open interest (Binance futures)', 'Order flow · Interés abierto (futuros de Binance)'],
    ['Order flow · Taux de financement en % (futures Binance)', 'Order flow · Funding rate in % (Binance futures)', 'Order flow · Tasa de financiación en % (futuros de Binance)'],
    ['Order flow · Ratio long / short des comptes (futures Binance)', 'Order flow · Long / short account ratio (Binance futures)', 'Order flow · Ratio long / short de cuentas (futuros de Binance)'],
    ['OBV (volume cumulé selon le sens)', 'OBV (on-balance volume)', 'OBV (volumen acumulado según el sentido)'],
    ['Niveaux automatiques (veille, jour, semaine)', 'Automatic levels (previous day, day, week)', 'Niveles automáticos (víspera, día, semana)'],
    ['Canal de Donchian', 'Donchian channel', 'Canal de Donchian'],
    ['Canal de Keltner', 'Keltner channel', 'Canal de Keltner'],
    ['VWAP ancré', 'Anchored VWAP', 'VWAP anclado'],
    ['VWAP ancré : clique sur la bougie de départ (double-clic : réglages)', 'Anchored VWAP: click the starting candle (double-click: settings)', 'VWAP anclado: haz clic en la vela de inicio (doble clic: ajustes)'],
    ['Achats dominants', 'Buyers dominate', 'Dominan las compras'],
    ['Ventes dominantes', 'Sellers dominate', 'Dominan las ventas'],
    ['Remise à zéro', 'Reset', 'Reinicio'],
    ['Jamais', 'Never', 'Nunca'],
    ['Chaque jour', 'Every day', 'Cada día'],
    ['Chaque semaine', 'Every week', 'Cada semana'],
    ['Les longs paient', 'Longs pay', 'Pagan los longs'],
    ['Les shorts paient', 'Shorts pay', 'Pagan los shorts'],
    ['Plus haut et plus bas de la veille', 'Previous day high and low', 'Máximo y mínimo de la víspera'],
    ['Ouverture du jour', 'Day open', 'Apertura del día'],
    ['Plus haut et plus bas de la semaine précédente', 'Previous week high and low', 'Máximo y mínimo de la semana anterior'],
    ['Veille', 'Previous day', 'Víspera'],
    ['Semaine précédente', 'Previous week', 'Semana anterior'],
    ['Période de l’ATR', 'ATR period', 'Periodo del ATR'],
    ['Multiplicateur', 'Multiplier', 'Multiplicador'],
    ['Tendance haussière', 'Uptrend', 'Tendencia alcista'],
    ['Tendance baissière', 'Downtrend', 'Tendencia bajista'],
    ['Afficher la valeur', 'Show the value', 'Mostrar el valor'],
    // Games and evaluation odds
    ['Entraînement', 'Training', 'Entrenamiento'],
    ['Exercices', 'Exercises', 'Ejercicios'],
    ['Résultats', 'Results', 'Resultados'],
    ['Entraînement — Tradio', 'Training — Tradio', 'Entrenamiento — Tradio'],
    ['De vrais graphiques, aucun argent réel.', 'Real charts, no real money.', 'Gráficos reales, sin dinero real.'],
    ['Devine la suite', 'Guess the next move', 'Adivina lo que sigue'],
    ['Défi du jour', 'Daily challenge', 'Reto del día'],
    ['Duels', 'Duels', 'Duelos'],
    ['Bonnes réponses', 'Correct answers', 'Respuestas correctas'],
    ['Série en cours', 'Current streak', 'Racha actual'],
    ['Meilleure série', 'Best streak', 'Mejor racha'],
    ['Le prix sera-t-il plus haut ou plus bas 20 bougies plus tard ?', 'Will the price be higher or lower 20 candles later?', '¿El precio estará más alto o más bajo 20 velas después?'],
    ['Graphique masqué', 'Masked chart', 'Gráfico oculto'],
    ['Analyse avant de répondre : zoome, déplace le graphique, trace tes niveaux et ajoute tes indicateurs, comme en replay.', 'Analyse before you answer: zoom, move the chart, draw your levels and add your indicators, as in replay.', 'Analiza antes de responder: haz zoom, mueve el gráfico, traza tus niveles y añade tus indicadores, como en el replay.'],
    ['Chargement du graphique…', 'Loading the chart…', 'Cargando el gráfico…'],
    ['Plus haut', 'Higher', 'Más alto'],
    ['Plus bas', 'Lower', 'Más bajo'],
    ['Graphique suivant', 'Next chart', 'Siguiente gráfico'],
    ['Un actif et une période réels tirés au hasard sur Binance. Les prix sont ramenés à une base 100 et les dates sont masquées jusqu’à la réponse. Le score reste sur cet appareil.', 'A real asset and period picked at random on Binance. Prices are rebased to 100 and dates stay hidden until you answer. The score stays on this device.', 'Un activo y un periodo reales elegidos al azar en Binance. Los precios se llevan a una base 100 y las fechas se ocultan hasta la respuesta. La puntuación se queda en este dispositivo.'],
    ['Analyse le graphique, puis réponds.', 'Study the chart, then answer.', 'Analiza el gráfico y responde.'],
    ['Impossible de charger un graphique. Réessaie.', 'Unable to load a chart. Try again.', 'No se pudo cargar un gráfico. Inténtalo de nuevo.'],
    ['Bonne réponse.', 'Correct.', 'Correcto.'],
    ['Raté.', 'Wrong.', 'Fallaste.'],
    ['bougies de 15 minutes', '15-minute candles', 'velas de 15 minutos'],
    ['bougies de 1 heure', '1-hour candles', 'velas de 1 hora'],
    ['bougies de 4 heures', '4-hour candles', 'velas de 4 horas'],
    ['Chargement du défi…', 'Loading the challenge…', 'Cargando el reto…'],
    ['Graphique du défi du jour', 'Daily challenge chart', 'Gráfico del reto del día'],
    ['Achat (long)', 'Buy (long)', 'Compra (long)'],
    ['Vente (short)', 'Sell (short)', 'Venta (short)'],
    ['Valider ma réponse', 'Submit my answer', 'Validar mi respuesta'],
    ['Se connecter pour participer', 'Sign in to take part', 'Inicia sesión para participar'],
    ['Le même graphique pour tout le monde, un seul essai par jour. Tu entres au dernier prix affiché : le résultat vaut −1 R au stop, objectif ÷ stop à l’objectif, sinon le résultat en cours après 40 bougies. Si une bougie touche les deux niveaux, le stop compte. Nouveau défi chaque jour à minuit UTC.', 'The same chart for everyone, one try per day. You enter at the last price shown: the result is −1 R at the stop, target ÷ stop at the target, otherwise the open result after 40 candles. If one candle touches both levels, the stop counts. A new challenge every day at midnight UTC.', 'El mismo gráfico para todos, un solo intento al día. Entras al último precio mostrado: el resultado vale −1 R en el stop, objetivo ÷ stop en el objetivo, y si no, el resultado en curso tras 40 velas. Si una vela toca los dos niveles, cuenta el stop. Nuevo reto cada día a medianoche UTC.'],
    ['Classement du jour', 'Today’s leaderboard', 'Clasificación del día'],
    ['Rang', 'Rank', 'Puesto'],
    ['Joueur', 'Player', 'Jugador'],
    ['Ton résultat du jour :', 'Your result today:', 'Tu resultado de hoy:'],
    ['Anonyme', 'Anonymous', 'Anónimo'],
    ['Choisis ton sens, ton stop et ton objectif. Un seul essai.', 'Pick your direction, stop and target. One try only.', 'Elige tu dirección, tu stop y tu objetivo. Un solo intento.'],
    ['Connecte-toi pour répondre et voir le classement.', 'Sign in to answer and see the leaderboard.', 'Inicia sesión para responder y ver la clasificación.'],
    ['Valider cette réponse ? Tu n’as qu’un seul essai par jour.', 'Submit this answer? You only get one try per day.', '¿Validar esta respuesta? Solo tienes un intento al día.'],
    ['Connecte-toi pour lancer ou rejoindre un duel.', 'Sign in to start or join a duel.', 'Inicia sesión para crear o unirte a un duelo.'],
    ['Créer un duel', 'Create a duel', 'Crear un duelo'],
    ['5 minutes', '5 minutes', '5 minutos'],
    ['15 minutes', '15 minutes', '15 minutos'],
    ['Créer le duel', 'Create the duel', 'Crear el duelo'],
    ['Deux joueurs, le même actif, le même temps. Chacun passe long, short ou sort quand il veut, au cours réel. Le meilleur résultat en % gagne. Chaque entrée coûte 0,02 %.', 'Two players, the same asset, the same time. Each goes long, short or flat whenever they want, at the real price. The best result in % wins. Each entry costs 0.02%.', 'Dos jugadores, el mismo activo, el mismo tiempo. Cada uno se pone long, short o sale cuando quiere, al precio real. Gana el mejor resultado en %. Cada entrada cuesta 0,02 %.'],
    ['Rejoindre avec un code', 'Join with a code', 'Unirse con un código'],
    ['Code', 'Code', 'Código'],
    ['Rejoindre', 'Join', 'Unirse'],
    ['Duels en attente d’un adversaire', 'Duels waiting for an opponent', 'Duelos a la espera de un rival'],
    ['Aucun duel en attente. Crée le tien et partage le code.', 'No duel is waiting. Create yours and share the code.', 'No hay duelos en espera. Crea el tuyo y comparte el código.'],
    ['Mes derniers duels', 'My latest duels', 'Mis últimos duelos'],
    ['Adversaire', 'Opponent', 'Rival'],
    ['Moi', 'Me', 'Yo'],
    ['Lui', 'Them', 'Rival'],
    ['Aucun duel pour le moment.', 'No duel yet.', 'Ningún duelo por ahora.'],
    ['Code à partager', 'Code to share', 'Código para compartir'],
    ['Annuler le duel', 'Cancel the duel', 'Cancelar el duelo'],
    ['Ma position', 'My position', 'Mi posición'],
    ['Cours pendant le duel', 'Price during the duel', 'Precio durante el duelo'],
    ['Sortir', 'Exit', 'Salir'],
    ['Retour aux duels', 'Back to duels', 'Volver a los duelos'],
    ['En attente d’un adversaire…', 'Waiting for an opponent…', 'Esperando a un rival…'],
    ['Duel en cours.', 'Duel in progress.', 'Duelo en curso.'],
    ['Égalité.', 'Draw.', 'Empate.'],
    ['Égalité', 'Draw', 'Empate'],
    ['Tu as gagné le duel.', 'You won the duel.', 'Has ganado el duelo.'],
    ['Tu as perdu le duel.', 'You lost the duel.', 'Has perdido el duelo.'],
    ['Aucune', 'None', 'Ninguna'],
    ['Gagné', 'Won', 'Ganado'],
    ['Perdu', 'Lost', 'Perdido'],
    ['Connecte-toi pour jouer.', 'Sign in to play.', 'Inicia sesión para jugar.'],
    ['Choisis un sens, un stop et un objectif proposés.', 'Pick one of the offered directions, stops and targets.', 'Elige una dirección, un stop y un objetivo de los propuestos.'],
    ['Tu as déjà joué le défi du jour.', 'You have already played today’s challenge.', 'Ya has jugado el reto del día.'],
    ['Impossible d’enregistrer ta réponse.', 'Unable to save your answer.', 'No se pudo guardar tu respuesta.'],
    ['Choisis un actif et une durée proposés.', 'Pick one of the offered assets and durations.', 'Elige un activo y una duración de los propuestos.'],
    ['Impossible de créer le duel.', 'Unable to create the duel.', 'No se pudo crear el duelo.'],
    ['Code de duel invalide.', 'Invalid duel code.', 'Código de duelo no válido.'],
    ['Ce duel n’est plus disponible.', 'This duel is no longer available.', 'Este duelo ya no está disponible.'],
    ['Tu ne peux pas rejoindre ton propre duel.', 'You cannot join your own duel.', 'No puedes unirte a tu propio duelo.'],
    ['Duel introuvable.', 'Duel not found.', 'Duelo no encontrado.'],
    ['Ce duel ne peut plus être annulé.', 'This duel can no longer be cancelled.', 'Este duelo ya no se puede cancelar.'],
    ['Le duel est terminé.', 'The duel is over.', 'El duelo ha terminado.'],
    ['Le duel n’a pas encore commencé.', 'The duel has not started yet.', 'El duelo aún no ha empezado.'],
    ['Position invalide.', 'Invalid position.', 'Posición no válida.'],
    ['Attends une seconde entre deux changements.', 'Wait a second between two changes.', 'Espera un segundo entre dos cambios.'],
    ['Les cours sont indisponibles pour le moment. Réessaie dans un instant.', 'Prices are unavailable right now. Try again in a moment.', 'Los precios no están disponibles ahora. Inténtalo de nuevo en un momento.'],
    ['Les exercices sont indisponibles pour le moment.', 'The exercises are unavailable right now.', 'Los ejercicios no están disponibles ahora.'],
    ['Les jeux ne sont pas configurés sur le serveur.', 'The games are not set up on the server.', 'Los juegos no están configurados en el servidor.'],
    ['Tes chances de passer l’évaluation', 'Your odds of passing the evaluation', 'Tus probabilidades de pasar la evaluación'],
    ['Calcul en cours…', 'Calculating…', 'Calculando…'],
    ['Taille des positions', 'Position size', 'Tamaño de las posiciones'],
    ['Réussite', 'Pass', 'Éxito'],
    ['Échec', 'Fail', 'Fracaso'],
    ['Sans résultat en 90 jours', 'No outcome in 90 days', 'Sin resultado en 90 días'],
    ['Jours pour réussir (médiane)', 'Days to pass (median)', 'Días para pasar (mediana)'],
    ['Simulation : chaque journée rejoue au hasard une de tes vraies journées du compte démo, en % du compte, 4 000 fois par ligne. « × 2 » veut dire des positions deux fois plus grosses que d’habitude. La limite de perte n’est contrôlée qu’en fin de journée, donc le risque réel est un peu plus élevé. Tes résultats passés ne garantissent rien.', 'Simulation: each day replays one of your real demo account days at random, in % of the account, 4,000 times per row. “× 2” means positions twice as large as usual. The loss limit is only checked at the end of the day, so the real risk is a little higher. Your past results guarantee nothing.', 'Simulación: cada día repite al azar uno de tus días reales de la cuenta demo, en % de la cuenta, 4000 veces por fila. «× 2» significa posiciones el doble de grandes de lo habitual. El límite de pérdida solo se comprueba al final del día, así que el riesgo real es algo mayor. Tus resultados pasados no garantizan nada.'],
    ['Impossible de charger tes trades du compte démo.', 'Unable to load your demo account trades.', 'No se pudieron cargar tus operaciones de la cuenta demo.'],
    ['Avec tes résultats actuels, aucune taille de position ne passe l’évaluation dans la simulation.', 'With your current results, no position size passes the evaluation in the simulation.', 'Con tus resultados actuales, ningún tamaño de posición pasa la evaluación en la simulación.'],
    ['Stop d’entrée : acheter au-dessus ou vendre en dessous du cours, pour jouer une cassure', 'Stop entry: buy above or sell below the price, to trade a breakout', 'Stop de entrada: comprar por encima o vender por debajo del precio, para operar una ruptura'],
    ['Buy stop · prix de déclenchement, au-dessus du cours (USD)', 'Buy stop · trigger price, above the market (USD)', 'Buy stop · precio de activación, por encima del precio (USD)'],
    ['Sell stop · prix de déclenchement, en dessous du cours (USD)', 'Sell stop · trigger price, below the market (USD)', 'Sell stop · precio de activación, por debajo del precio (USD)'],
    ['Placer le buy stop', 'Place buy stop', 'Colocar buy stop'],
    ['Placer le sell stop', 'Place sell stop', 'Colocar sell stop'],
    ['Buy stop : l’ordre achète au marché dès que le cours monte jusqu’à ton prix, pour suivre une cassure. La marge est réservée en attendant.', 'Buy stop: the order buys at market as soon as the price rises to your level, to follow a breakout. The margin is reserved meanwhile.', 'Buy stop: la orden compra a mercado en cuanto el precio sube hasta tu nivel, para seguir una ruptura. El margen queda reservado mientras tanto.'],
    ['Sell stop : l’ordre ouvre un short au marché dès que le cours descend jusqu’à ton prix. La marge est réservée en attendant.', 'Sell stop: the order opens a short at market as soon as the price falls to your level. The margin is reserved meanwhile.', 'Sell stop: la orden abre un corto a mercado en cuanto el precio baja hasta tu nivel. El margen queda reservado mientras tanto.'],
    ['Type d’ordre invalide : un ordre stop demande un prix de déclenchement.', 'Invalid order type: a stop order needs a trigger price.', 'Tipo de orden no válido: una orden stop necesita un precio de activación.'],
    ['Liste', 'List', 'Lista'],
    ['Alertes', 'Alerts', 'Alertas'],
    ['Liste de surveillance', 'Watchlist', 'Lista de seguimiento'],
    ['Alertes de prix', 'Price alerts', 'Alertas de precio'],
    ['Retirer de la liste', 'Remove from the list', 'Quitar de la lista'],
    ['Ta liste est vide.', 'Your list is empty.', 'Tu lista está vacía.'],
    ['Cryptos actualisées toutes les 15 s, autres actifs toutes les 2 min.', 'Cryptos refreshed every 15 s, other assets every 2 min.', 'Criptos actualizadas cada 15 s, otros activos cada 2 min.'],
    ['Supprimer l’alerte', 'Delete the alert', 'Eliminar la alerta'],
    ['Activer les notifications du navigateur', 'Turn on browser notifications', 'Activar las notificaciones del navegador'],
    ['Notifications du navigateur activées.', 'Browser notifications are on.', 'Notificaciones del navegador activadas.'],
    ['Notifications du navigateur indisponibles : l’alerte s’affiche seulement sur la page, avec un son.', 'Browser notifications unavailable: the alert only shows on the page, with a sound.', 'Notificaciones del navegador no disponibles: la alerta solo aparece en la página, con un sonido.'],
    ['Aucune alerte. Clic droit sur le graphique pour en poser une à un prix.', 'No alerts. Right-click the chart to set one at a price.', 'Sin alertas. Clic derecho en el gráfico para poner una a un precio.'],
    ['Vérifiées tant qu’une page Graphiques est ouverte : en continu pour les actifs affichés, toutes les 20 s pour les cryptos.', 'Checked while a Charts page is open: continuously for the assets on screen, every 20 s for cryptos.', 'Se comprueban mientras haya una página de Gráficos abierta: en continuo para los activos mostrados, cada 20 s para las criptos.'],
    ['Prix d’alerte invalide.', 'Invalid alert price.', 'Precio de alerta no válido.'],
    ['50 alertes au maximum : supprime-en une d’abord.', '50 alerts at most: delete one first.', '50 alertas como máximo: elimina una primero.'],
    ['Actualités', 'News', 'Noticias'],
    ['Thème des actualités', 'News topic', 'Tema de las noticias'],
    ['Crypto', 'Crypto', 'Cripto'],
    ['Titres en anglais, publiés par Cointelegraph, Decrypt, MarketWatch et Investing.com. Chaque lien ouvre l’article sur le site de sa source.', 'Headlines in English, published by Cointelegraph, Decrypt, MarketWatch and Investing.com. Each link opens the article on its source’s site.', 'Titulares en inglés, publicados por Cointelegraph, Decrypt, MarketWatch e Investing.com. Cada enlace abre el artículo en el sitio de su fuente.'],
    ['Calendrier économique · cette semaine', 'Economic calendar · this week', 'Calendario económico · esta semana'],
    ['Importance des annonces', 'Importance of the releases', 'Importancia de los anuncios'],
    ['Heure', 'Time', 'Hora'],
    ['Devise', 'Currency', 'Divisa'],
    ['Annonce', 'Release', 'Anuncio'],
    ['Impact', 'Impact', 'Impacto'],
    ['Prévision', 'Forecast', 'Previsión'],
    ['Précédent', 'Previous', 'Anterior'],
    ['Impact fort', 'High impact', 'Impacto alto'],
    ['Moyen et fort', 'Medium and high', 'Medio y alto'],
    ['Fort', 'High', 'Alto'],
    ['Moyen', 'Medium', 'Medio'],
    ['Faible', 'Low', 'Bajo'],
    ['Férié', 'Holiday', 'Festivo'],
    ['Aucune actualité disponible pour le moment.', 'No news available right now.', 'No hay noticias disponibles por ahora.'],
    ['Aucune annonce de ce niveau cette semaine.', 'No release of this level this week.', 'Ningún anuncio de este nivel esta semana.'],
    ['Calendrier indisponible pour le moment.', 'Calendar unavailable right now.', 'Calendario no disponible por ahora.'],
    ['Le calendrier n’a pas pu être chargé : réessaie dans quelques minutes.', 'The calendar could not be loaded: try again in a few minutes.', 'No se pudo cargar el calendario: vuelve a intentarlo en unos minutos.'],
    ['Heures affichées dans ton fuseau horaire. Source : Forex Factory, mis à jour toutes les 30 minutes.', 'Times shown in your time zone. Source: Forex Factory, updated every 30 minutes.', 'Horas mostradas en tu zona horaria. Fuente: Forex Factory, actualizado cada 30 minutos.'],
    ['Profondeur enregistrée en direct (± % du cours)', 'Depth recorded live (± % of the price)', 'Profundidad registrada en directo (± % del precio)'],
    ['Période affichée', 'Displayed period', 'Periodo mostrado'],
    ['10 min', '10 min', '10 min'],
    ['1 j', '1 d', '1 d'],
    ['7 j', '7 d', '7 d'],
    ['30 j', '30 d', '30 d'],
    ['90 j', '90 d', '90 d'],
    // Chart page frame
    ['Outils du graphique', 'Chart tools', 'Herramientas del gráfico'],
    ['Moteur de graphique', 'Chart engine', 'Motor del gráfico'],
    ['Formes et texte', 'Shapes and text', 'Formas y texto'],
    ['Flux d’options, GEX et volatilité implicite (BTC et ETH)', 'Options flow, GEX and implied volatility (BTC and ETH)', 'Flujo de opciones, GEX y volatilidad implícita (BTC y ETH)'],
    ['Menu Tradio', 'Tradio menu', 'Menú de Tradio'],
    ['Disposition des graphiques', 'Chart layout', 'Disposición de los gráficos'],
    ['Toutes les unités de temps', 'All time units', 'Todas las unidades de tiempo'],
    ['Réglages du graphique', 'Chart settings', 'Ajustes del gráfico'],
    ['Apparence du graphique…', 'Chart appearance…', 'Apariencia del gráfico…'],
    ['Ordres et positions', 'Orders and positions', 'Órdenes y posiciones'],
    ['Panneaux', 'Panels', 'Paneles'],
    ['Secondes', 'Seconds', 'Segundos'],
    ['Minutes', 'Minutes', 'Minutos'],
    ['Heures', 'Hours', 'Horas'],
    ['Jours', 'Days', 'Días'],
    ['1 seconde', '1 second', '1 segundo'],
    ['5 secondes', '5 seconds', '5 segundos'],
    ['15 secondes', '15 seconds', '15 segundos'],
    ['1 minute', '1 minute', '1 minuto'],
    ['3 minutes', '3 minutes', '3 minutos'],
    ['4 heures', '4 hours', '4 horas'],
    ['1 jour', '1 day', '1 día'],
    ['1 semaine', '1 week', '1 semana'],
    ['1 mois', '1 month', '1 mes'],
    ['1J', '1D', '1D'],
    ['1S', '1W', '1S'],
    ['Retirer de la barre', 'Remove from the bar', 'Quitar de la barra'],
    ['Ajouter à la barre', 'Add to the bar', 'Añadir a la barra'],
    ['Rechercher un indicateur', 'Search for an indicator', 'Buscar un indicador'],
    ['Tous', 'All', 'Todos'],
    ['Affichés', 'On the chart', 'En el gráfico'],
    ['Tendance', 'Trend', 'Tendencia'],
    ['Oscillateurs', 'Oscillators', 'Osciladores'],
    ['Volume et profils', 'Volume and profiles', 'Volumen y perfiles'],
    ['Dérivés et options', 'Derivatives and options', 'Derivados y opciones'],
    ['Niveaux et séances', 'Levels and sessions', 'Niveles y sesiones'],
    ['Aucun indicateur ne correspond.', 'No indicator matches.', 'Ningún indicador coincide.'],
    ['Aucun indicateur affiché.', 'No indicator on the chart.', 'Ningún indicador en el gráfico.'],
    ['Aucun indicateur personnel.', 'No indicator of your own.', 'Ningún indicador propio.'],
    ['Order flow', 'Order flow', 'Order flow']
];

// Patterns for texts that contain values: [regex per language source, builder per language]
const PATTERNS = [
    {
        match: [/^Historique depuis le ([\d-]+)$/, /^History since ([\d-]+)$/, /^Historial desde el ([\d-]+)$/],
        build: [(date) => `Historique depuis le ${date}`, (date) => `History since ${date}`, (date) => `Historial desde el ${date}`]
    },
    {
        match: [/^Historique complet depuis le ([\d-]+)$/, /^Full history since ([\d-]+)$/, /^Historial completo desde el ([\d-]+)$/],
        build: [(date) => `Historique complet depuis le ${date}`, (date) => `Full history since ${date}`, (date) => `Historial completo desde el ${date}`]
    },
    {
        match: [/^Paramètres : (.+)$/, /^Settings: (.+)$/, /^Ajustes: (.+)$/],
        build: [(name) => `Paramètres : ${lookup.get(name)?.[0] ?? name}`, (name) => `Settings: ${lookup.get(name)?.[1] ?? name}`, (name) => `Ajustes: ${lookup.get(name)?.[2] ?? name}`]
    },
    {
        match: [/^(\d+) séances$/, /^(\d+) sessions$/, /^(\d+) sesiones$/],
        build: [(v) => `${v} séances`, (v) => `${v} sessions`, (v) => `${v} sesiones`]
    },
    {
        match: [/^(Canal de Donchian|Canal de Keltner) (.+)$/, /^(Donchian channel|Keltner channel) (.+)$/, /^(Canal de Donchian|Canal de Keltner) (.+)$/],
        build: [(name, v) => `${name.replace('Donchian channel', 'Canal de Donchian').replace('Keltner channel', 'Canal de Keltner')} ${v}`, (name, v) => `${name.replace('Canal de Donchian', 'Donchian channel').replace('Canal de Keltner', 'Keltner channel')} ${v}`, (name, v) => `${name.replace('Donchian channel', 'Canal de Donchian').replace('Keltner channel', 'Canal de Keltner')} ${v}`]
    },
    {
        match: [/^Il faut au moins (\d+) trades clôturés sur (\d+) jours différents du compte démo\. Tu en as (\d+) sur (\d+) jour\(s\)\.$/, /^At least (\d+) closed trades over (\d+) different days of the demo account are needed\. You have (\d+) over (\d+) day\(s\)\.$/, /^Se necesitan al menos (\d+) operaciones cerradas en (\d+) días distintos de la cuenta demo\. Tienes (\d+) en (\d+) día\(s\)\.$/],
        build: [(a, b, c, d) => `Il faut au moins ${a} trades clôturés sur ${b} jours différents du compte démo. Tu en as ${c} sur ${d} jour(s).`, (a, b, c, d) => `At least ${a} closed trades over ${b} different days of the demo account are needed. You have ${c} over ${d} day(s).`, (a, b, c, d) => `Se necesitan al menos ${a} operaciones cerradas en ${b} días distintos de la cuenta demo. Tienes ${c} en ${d} día(s).`]
    },
    {
        match: [/^Calcul sur tes (\d+) derniers trades clôturés du compte démo, répartis sur (\d+) jours\.$/, /^Based on your last (\d+) closed demo account trades, spread over (\d+) days\.$/, /^Cálculo con tus últimas (\d+) operaciones cerradas de la cuenta demo, repartidas en (\d+) días\.$/],
        build: [(a, b) => `Calcul sur tes ${a} derniers trades clôturés du compte démo, répartis sur ${b} jours.`, (a, b) => `Based on your last ${a} closed demo account trades, spread over ${b} days.`, (a, b) => `Cálculo con tus últimas ${a} operaciones cerradas de la cuenta demo, repartidas en ${b} días.`]
    },
    {
        match: [/^Meilleure taille : × (\S+) de ta taille habituelle, avec (.+) de réussite\.$/, /^Best size: × (\S+) of your usual size, with a (.+) pass rate\.$/, /^Mejor tamaño: × (\S+) de tu tamaño habitual, con (.+) de éxito\.$/],
        build: [(a, b) => `Meilleure taille : × ${a} de ta taille habituelle, avec ${b} de réussite.`, (a, b) => `Best size: × ${a} of your usual size, with a ${b} pass rate.`, (a, b) => `Mejor tamaño: × ${a} de tu tamaño habitual, con ${b} de éxito.`]
    },
    {
        match: [/^Comparaison : (.+)$/, /^Comparison: (.+)$/, /^Comparación: (.+)$/],
        build: [(v) => `Comparaison : ${v}`, (v) => `Comparison: ${v}`, (v) => `Comparación: ${v}`]
    },
    {
        match: [/^(.+) sur 24 h$/, /^(.+) over 24h$/, /^(.+) en 24 h$/],
        build: [(v) => `${v} sur 24 h`, (v) => `${v} over 24h`, (v) => `${v} en 24 h`]
    },
    {
        match: [/^(.+) · séance en cours$/, /^(.+) · session in progress$/, /^(.+) · sesión en curso$/],
        build: [(v) => `${v} · séance en cours`, (v) => `${v} · session in progress`, (v) => `${v} · sesión en curso`]
    },
    {
        match: [/^(.+) · clôture du (.+)$/, /^(.+) · close on (.+)$/, /^(.+) · cierre del (.+)$/],
        build: [(v, d) => `${v} · clôture du ${d}`, (v, d) => `${v} · close on ${d}`, (v, d) => `${v} · cierre del ${d}`]
    },
    {
        match: [/^(\S+) perpétuel$/, /^(\S+) perpetual$/, /^(\S+) perpetuo$/],
        build: [(v) => `${v} perpétuel`, (v) => `${v} perpetual`, (v) => `${v} perpetuo`]
    },
    {
        match: [/^(.+) cryptos suivies$/, /^(.+) cryptos tracked$/, /^(.+) criptos seguidas$/],
        build: [(v) => `${v} cryptos suivies`, (v) => `${v} cryptos tracked`, (v) => `${v} criptos seguidas`]
    },
    {
        match: [/^Dernière mise à jour : (.+)$/, /^Last update: (.+)$/, /^Última actualización: (.+)$/],
        build: [(v) => `Dernière mise à jour : ${v}`, (v) => `Last update: ${v}`, (v) => `Última actualización: ${v}`]
    },
    {
        match: [/^Repli maximal : (.+)$/, /^Max drawdown: (.+)$/, /^Caída máxima: (.+)$/],
        build: [(v) => `Repli maximal : ${v}`, (v) => `Max drawdown: ${v}`, (v) => `Caída máxima: ${v}`]
    },
    {
        match: [/^Chargement de (.+)…$/, /^Loading (.+)…$/, /^Cargando (.+)…$/],
        build: [(v) => `Chargement de ${v}…`, (v) => `Loading ${v}…`, (v) => `Cargando ${v}…`]
    },
    {
        match: [/^Impossible de charger les cotations de (.+)\.$/, /^Unable to load quotes for (.+)\.$/, /^No se pueden cargar las cotizaciones de (.+)\.$/],
        build: [(v) => `Impossible de charger les cotations de ${v}.`, (v) => `Unable to load quotes for ${v}.`, (v) => `No se pueden cargar las cotizaciones de ${v}.`]
    },
    {
        match: [/^(.+) UTC · (\d+) bougie\(s\) restante\(s\)$/, /^(.+) UTC · (\d+) candle\(s\) left$/, /^(.+) UTC · (\d+) vela\(s\) restante\(s\)$/],
        build: [(d, n) => `${d} UTC · ${n} bougie(s) restante(s)`, (d, n) => `${d} UTC · ${n} candle(s) left`, (d, n) => `${d} UTC · ${n} vela(s) restante(s)`]
    },
    {
        match: [/^Clôture partielle à (.+) · P&L (.+)\.$/, /^Partial close at (.+) · P&L (.+)\.$/, /^Cierre parcial a (.+) · P&L (.+)\.$/],
        build: [(a, b) => `Clôture partielle à ${a} · P&L ${b}.`, (a, b) => `Partial close at ${a} · P&L ${b}.`, (a, b) => `Cierre parcial a ${a} · P&L ${b}.`]
    },
    {
        match: [/^Quantité calculée : (.+) pour un risque de (.+)\.$/, /^Computed quantity: (.+) for a risk of (.+)\.$/, /^Cantidad calculada: (.+) para un riesgo de (.+)\.$/],
        build: [(a, b) => `Quantité calculée : ${a} pour un risque de ${b}.`, (a, b) => `Computed quantity: ${a} for a risk of ${b}.`, (a, b) => `Cantidad calculada: ${a} para un riesgo de ${b}.`]
    },
    {
        match: [/^Quantité limitée par la marge disponible : (.+)\.$/, /^Quantity limited by the available margin: (.+)\.$/, /^Cantidad limitada por el margen disponible: (.+)\.$/],
        build: [(a) => `Quantité limitée par la marge disponible : ${a}.`, (a) => `Quantity limited by the available margin: ${a}.`, (a) => `Cantidad limitada por el margen disponible: ${a}.`]
    },
    {
        match: [/^Stop suiveur à (.+) du cours$/, /^Trailing stop (.+) from the price$/, /^Stop dinámico a (.+) del precio$/],
        build: [(a) => `Stop suiveur à ${a} du cours`, (a) => `Trailing stop ${a} from the price`, (a) => `Stop dinámico a ${a} del precio`]
    },
    {
        match: [/^Point mort à (.+)$/, /^Break-even at (.+)$/, /^Punto de equilibrio en (.+)$/],
        build: [(a) => `Point mort à ${a}`, (a) => `Break-even at ${a}`, (a) => `Punto de equilibrio en ${a}`]
    },
    {
        match: [/^Buy limit à (.+)$/, /^Buy limit at (.+)$/, /^Buy limit a (.+)$/],
        build: [(a) => `Buy limit à ${a}`, (a) => `Buy limit at ${a}`, (a) => `Buy limit a ${a}`]
    },
    {
        match: [/^Sell limit à (.+)$/, /^Sell limit at (.+)$/, /^Sell limit a (.+)$/],
        build: [(a) => `Sell limit à ${a}`, (a) => `Sell limit at ${a}`, (a) => `Sell limit a ${a}`]
    },
    {
        match: [/^(Long|Short) (\S+) ouvert à (.+)\.$/, /^(Long|Short) (\S+) opened at (.+)\.$/, /^(Long|Short) (\S+) abierto a (.+)\.$/],
        build: [(s, a, p) => `${s} ${a} ouvert à ${p}.`, (s, a, p) => `${s} ${a} opened at ${p}.`, (s, a, p) => `${s} ${a} abierto a ${p}.`]
    },
    {
        match: [/^(Buy|Sell) limit (\S+) en attente à (.+)\.$/, /^(Buy|Sell) limit (\S+) pending at (.+)\.$/, /^(Buy|Sell) limit (\S+) pendiente a (.+)\.$/],
        build: [(s, a, p) => `${s} limit ${a} en attente à ${p}.`, (s, a, p) => `${s} limit ${a} pending at ${p}.`, (s, a, p) => `${s} limit ${a} pendiente a ${p}.`]
    },
    {
        match: [/^Position fermée à (.+) · P&L (.+)\.$/, /^Position closed at (.+) · P&L (.+)\.$/, /^Posición cerrada a (.+) · P&L (.+)\.$/],
        build: [(p, g) => `Position fermée à ${p} · P&L ${g}.`, (p, g) => `Position closed at ${p} · P&L ${g}.`, (p, g) => `Posición cerrada a ${p} · P&L ${g}.`]
    },
    {
        match: [/^Sortie limite enregistrée à (.+)\.$/, /^Limit exit saved at (.+)\.$/, /^Salida límite registrada a (.+)\.$/],
        build: [(p) => `Sortie limite enregistrée à ${p}.`, (p) => `Limit exit saved at ${p}.`, (p) => `Salida límite registrada a ${p}.`]
    },
    {
        match: [/^Un seuil était déjà atteint\. Position fermée à (.+)\.$/, /^A level was already reached\. Position closed at (.+)\.$/, /^Ya se había alcanzado un nivel\. Posición cerrada a (.+)\.$/],
        build: [(p) => `Un seuil était déjà atteint. Position fermée à ${p}.`, (p) => `A level was already reached. Position closed at ${p}.`, (p) => `Ya se había alcanzado un nivel. Posición cerrada a ${p}.`]
    },
    {
        match: [/^Ordre envoyé au cours de (.+)…$/, /^Order sent at (.+)…$/, /^Orden enviada al precio de (.+)…$/],
        build: [(v) => `Ordre envoyé au cours de ${v}…`, (v) => `Order sent at ${v}…`, (v) => `Orden enviada al precio de ${v}…`]
    },
    {
        match: [/^Retrait accepté : (.+) pour toi\.$/, /^Payout accepted: (.+) for you\.$/, /^Retiro aceptado: (.+) para ti\.$/],
        build: [(v) => `Retrait accepté : ${v} pour toi.`, (v) => `Payout accepted: ${v} for you.`, (v) => `Retiro aceptado: ${v} para ti.`]
    },
    {
        match: [/^Évaluation (.+) démarrée\.$/, /^(.+) evaluation started\.$/, /^Evaluación (.+) iniciada\.$/],
        build: [(v) => `Évaluation ${v} démarrée.`, (v) => `${v} evaluation started.`, (v) => `Evaluación ${v} iniciada.`]
    },
    {
        match: [/^Demander un retrait de (.+) \? La limite de perte passe alors à son niveau bloqué\.$/, /^Request a payout of (.+)\? The loss limit then moves to its locked level\.$/, /^¿Solicitar un retiro de (.+)\? El límite de pérdida pasa entonces a su nivel bloqueado\.$/],
        build: [(v) => `Demander un retrait de ${v} ? La limite de perte passe alors à son niveau bloqué.`, (v) => `Request a payout of ${v}? The loss limit then moves to its locked level.`, (v) => `¿Solicitar un retiro de ${v}? El límite de pérdida pasa entonces a su nivel bloqueado.`]
    },
    {
        match: [/^Démarrer une évaluation (.+) \?$/, /^Start a (.+) evaluation\?$/, /^¿Empezar una evaluación (.+)\?$/],
        build: [(v) => `Démarrer une évaluation ${v} ?`, (v) => `Start a ${v} evaluation?`, (v) => `¿Empezar una evaluación ${v}?`]
    },
    {
        match: [/^Il faut (\d+) jours de trading depuis le dernier retrait$/, /^(\d+) trading days are required since the last payout$/, /^Se necesitan (\d+) días de trading desde el último retiro$/],
        build: [(n) => `Il faut ${n} jours de trading depuis le dernier retrait`, (n) => `${n} trading days are required since the last payout`, (n) => `Se necesitan ${n} días de trading desde el último retiro`]
    },
    {
        match: [/^Prop (.+) · Évaluation$/, /^Prop (.+) · Evaluation$/, /^Prop (.+) · Evaluación$/],
        build: [(v) => `Prop ${v} · Évaluation`, (v) => `Prop ${v} · Evaluation`, (v) => `Prop ${v} · Evaluación`]
    },
    {
        match: [/^Prop (.+) · Financé$/, /^Prop (.+) · Funded$/, /^Prop (.+) · Financiada$/],
        build: [(v) => `Prop ${v} · Financé`, (v) => `Prop ${v} · Funded`, (v) => `Prop ${v} · Financiada`]
    },
    {
        match: [/^Objectif (.+) · Limite de perte (.+)$/, /^Target (.+) · Loss limit (.+)$/, /^Objetivo (.+) · Límite de pérdida (.+)$/],
        build: [(a, b) => `Objectif ${a} · Limite de perte ${b}`, (a, b) => `Target ${a} · Loss limit ${b}`, (a, b) => `Objetivo ${a} · Límite de pérdida ${b}`]
    },
    {
        match: [/^Limite de perte (.+) · Jours qualifiants (.+)$/, /^Loss limit (.+) · Qualifying days (.+)$/, /^Límite de pérdida (.+) · Días válidos (.+)$/],
        build: [(a, b) => `Limite de perte ${a} · Jours qualifiants ${b}`, (a, b) => `Loss limit ${a} · Qualifying days ${b}`, (a, b) => `Límite de pérdida ${a} · Días válidos ${b}`]
    },
    {
        match: [/^Ce fichier est trop gros : (\d+) caractères au maximum\.$/, /^This file is too large: (\d+) characters at most\.$/, /^Este archivo es demasiado grande: (\d+) caracteres como máximo\.$/],
        build: [(n) => `Ce fichier est trop gros : ${n} caractères au maximum.`, (n) => `This file is too large: ${n} characters at most.`, (n) => `Este archivo es demasiado grande: ${n} caracteres como máximo.`]
    },
    {
        // Legend of an indicator: its name, then a summary that reads the same in every language.
        match: [/^(.+?) (\d+ min · (?:cryptos?|criptos)|± \d+)$/, /^(.+?) (\d+ min · (?:cryptos?|criptos)|± \d+)$/, /^(.+?) (\d+ min · (?:cryptos?|criptos)|± \d+)$/],
        build: [(name, summary) => `${lookup.get(name)?.[0] ?? name} ${summary.replace(/cryptos?|criptos/, 'cryptos')}`, (name, summary) => `${lookup.get(name)?.[1] ?? name} ${summary.replace(/cryptos?|criptos/, 'crypto')}`, (name, summary) => `${lookup.get(name)?.[2] ?? name} ${summary.replace(/cryptos?|criptos/, 'criptos')}`]
    },
    {
        match: [/^(Buy|Sell) stop à (.+)$/, /^(Buy|Sell) stop at (.+)$/, /^(Buy|Sell) stop a (.+)$/],
        build: [(s, a) => `${s} stop à ${a}`, (s, a) => `${s} stop at ${a}`, (s, a) => `${s} stop a ${a}`]
    },
    {
        match: [/^(Buy|Sell) stop (\S+) en attente à (.+)\.$/, /^(Buy|Sell) stop (\S+) pending at (.+)\.$/, /^(Buy|Sell) stop (\S+) pendiente a (.+)\.$/],
        build: [(s, a, p) => `${s} stop ${a} en attente à ${p}.`, (s, a, p) => `${s} stop ${a} pending at ${p}.`, (s, a, p) => `${s} stop ${a} pendiente a ${p}.`]
    },
    {
        match: [/^Alerte de prix à (.+)$/, /^Price alert at (.+)$/, /^Alerta de precio a (.+)$/],
        build: [(a) => `Alerte de prix à ${a}`, (a) => `Price alert at ${a}`, (a) => `Alerta de precio a ${a}`]
    },
    {
        match: [/^Retirer (\S+) de la liste$/, /^Remove (\S+) from the list$/, /^Quitar (\S+) de la lista$/],
        build: [(a) => `Retirer ${a} de la liste`, (a) => `Remove ${a} from the list`, (a) => `Quitar ${a} de la lista`]
    },
    {
        match: [/^Ajouter (\S+) à la liste$/, /^Add (\S+) to the list$/, /^Añadir (\S+) a la lista$/],
        build: [(a) => `Ajouter ${a} à la liste`, (a) => `Add ${a} to the list`, (a) => `Añadir ${a} a la lista`]
    },
    {
        match: [/^Retirer (\S+) de la liste$/, /^Remove (\S+) from the list$/, /^Quitar (\S+) de la lista$/],
        build: [(a) => `Retirer ${a} de la liste`, (a) => `Remove ${a} from the list`, (a) => `Quitar ${a} de la lista`]
    },
    {
        match: [/^Afficher (\S+\/\S+|[A-Z0-9.:-]+)$/, /^Show (\S+\/\S+|[A-Z0-9.:-]+)$/, /^Mostrar (\S+\/\S+|[A-Z0-9.:-]+)$/],
        build: [(a) => `Afficher ${a}`, (a) => `Show ${a}`, (a) => `Mostrar ${a}`]
    },
    {
        match: [/^Prix de l’alerte sur (\S+)$/, /^Alert price on (\S+)$/, /^Precio de la alerta en (\S+)$/],
        build: [(a) => `Prix de l’alerte sur ${a}`, (a) => `Alert price on ${a}`, (a) => `Precio de la alerta en ${a}`]
    },
    {
        match: [/^Créer l’alerte sur (\S+)$/, /^Create the alert on (\S+)$/, /^Crear la alerta en (\S+)$/],
        build: [(a) => `Créer l’alerte sur ${a}`, (a) => `Create the alert on ${a}`, (a) => `Crear la alerta en ${a}`]
    },
    {
        match: [/^Alerte de prix · (\S+)$/, /^Price alert · (\S+)$/, /^Alerta de precio · (\S+)$/],
        build: [(a) => `Alerte de prix · ${a}`, (a) => `Price alert · ${a}`, (a) => `Alerta de precio · ${a}`]
    },
    {
        match: [/^Au-dessus de (.+) · cours (.+)$/, /^Above (.+) · price (.+)$/, /^Por encima de (.+) · precio (.+)$/],
        build: [(a, b) => `Au-dessus de ${a} · cours ${b}`, (a, b) => `Above ${a} · price ${b}`, (a, b) => `Por encima de ${a} · precio ${b}`]
    },
    {
        match: [/^Sous (.+) · cours (.+)$/, /^Below (.+) · price (.+)$/, /^Por debajo de (.+) · precio (.+)$/],
        build: [(a, b) => `Sous ${a} · cours ${b}`, (a, b) => `Below ${a} · price ${b}`, (a, b) => `Por debajo de ${a} · precio ${b}`]
    },
    {
        match: [/^il y a (\d+) min$/, /^(\d+) min ago$/, /^hace (\d+) min$/],
        build: [(a) => `il y a ${a} min`, (a) => `${a} min ago`, (a) => `hace ${a} min`]
    },
    {
        match: [/^il y a (\d+) h$/, /^(\d+) h ago$/, /^hace (\d+) h$/],
        build: [(a) => `il y a ${a} h`, (a) => `${a} h ago`, (a) => `hace ${a} h`]
    }
];

const lookup = new Map();
ROWS.forEach((row) => row.forEach((text) => {
    if (!lookup.has(text)) lookup.set(text, row);
}));

const readLanguage = () => {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (LANGUAGES[saved]) return saved;
    } catch {}
    return null;
};
const FRENCH_ZONES = new Set(['Europe/Paris', 'Europe/Monaco', 'Europe/Brussels', 'Europe/Luxembourg', 'Indian/Reunion', 'Indian/Mayotte', 'America/Martinique', 'America/Guadeloupe', 'America/Cayenne', 'Pacific/Noumea', 'Pacific/Tahiti']);
const SPANISH_ZONES = new Set(['Europe/Madrid', 'Atlantic/Canary', 'Africa/Ceuta', 'America/Mexico_City', 'America/Bogota', 'America/Lima', 'America/Santiago', 'America/Caracas', 'America/Montevideo', 'America/Asuncion', 'America/La_Paz', 'America/Guayaquil']);
const ENGLISH_ZONES = new Set(['Europe/London', 'Europe/Dublin', 'Europe/Jersey', 'Europe/Guernsey', 'Europe/Isle_of_Man']);
const detectLanguage = () => {
    try {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
        if (FRENCH_ZONES.has(zone)) return 'fr';
        if (ENGLISH_ZONES.has(zone) || zone.startsWith('Australia/')) return 'en';
        if (SPANISH_ZONES.has(zone) || zone.startsWith('America/Argentina/')) return 'es';
        for (const tag of navigator.languages ?? [navigator.language]) {
            const code = String(tag).slice(0, 2).toLowerCase();
            if (LANGUAGES[code]) return code;
        }
    } catch {}
    return 'en';
};
let language = readLanguage() ?? detectLanguage();

export const getLanguage = () => language ?? 'fr';

const translate = (text) => {
    const index = ORDER.indexOf(language);
    const core = text.trim();
    if (!core) return text;
    const normalised = core.replace(/\s+/g, ' ');
    let result = lookup.get(normalised)?.[index] ?? lookup.get(normalised.replace(/'/g, '’'))?.[index];
    if (result == null) {
        for (const pattern of PATTERNS) {
            for (const expression of pattern.match) {
                const found = expression.exec(normalised);
                if (found) {
                    result = pattern.build[index](...found.slice(1));
                    break;
                }
            }
            if (result != null) break;
        }
    }
    if (result == null || result === core) return text;
    return text.replace(core, () => result);
};

// Browser dialogs are not part of the page, so the observer never sees their text.
for (const name of ['confirm', 'alert', 'prompt']) {
    const native = window[name].bind(window);
    window[name] = (message, ...rest) => native(language ? translate(String(message ?? '')) : message, ...rest);
}

const ATTRIBUTES = ['title', 'placeholder', 'aria-label', 'alt'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'CANVAS', 'SVG', 'TEXTAREA']);

const translateNode = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
        const next = translate(node.nodeValue);
        if (next !== node.nodeValue) node.nodeValue = next;
        return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || SKIP.has(node.tagName.toUpperCase()) || node.closest?.('[data-no-translate]')) return;
    for (const attribute of ATTRIBUTES) {
        const value = node.getAttribute(attribute);
        if (value) {
            const next = translate(value);
            if (next !== value) node.setAttribute(attribute, next);
        }
    }
    node.childNodes.forEach(translateNode);
};

const syncSelects = () => {
    document.querySelectorAll('[data-language-select]').forEach((select) => {
        if (select.options.length === 0) {
            for (const [code, label] of Object.entries(LANGUAGES)) select.append(new Option(label, code));
            select.addEventListener('change', () => setLanguage(select.value));
        }
        const pageLanguage = document.documentElement.lang?.slice(0, 2);
        select.value = language ?? (LANGUAGES[pageLanguage] ? pageLanguage : 'fr');
    });
};

export const setLanguage = (next) => {
    if (!LANGUAGES[next]) throw new TypeError('Unknown language');
    language = next;
    try {
        localStorage.setItem(STORAGE_KEY, next);
    } catch {}
    document.documentElement.lang = next;
    translateNode(document.body);
    document.title = translate(document.title);
    syncSelects();
};

const start = () => {
    syncSelects();
    if (language) {
        document.documentElement.lang = language;
        translateNode(document.body);
        document.title = translate(document.title);
    }
    new MutationObserver((mutations) => {
        if (!language) return;
        for (const mutation of mutations) {
            if (mutation.type === 'characterData') translateNode(mutation.target);
            else if (mutation.type === 'attributes') translateNode(mutation.target);
            else mutation.addedNodes.forEach(translateNode);
        }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();

window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY && LANGUAGES[event.newValue]) setLanguage(event.newValue);
});
