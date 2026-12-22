// chat.js — Logique principale du chat sécurisé E2EE
// Connexion Supabase, chiffrement, temps réel

(function() {
    // ============================================
    // CONFIGURATION — À MODIFIER AVEC VOS VALEURS
    // ============================================
const SUPABASE_URL = 'https://wxrfeprrfyofutfqlkjc.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_iWbGcT8KZId2EivZLy4wfw_k4SGpIYB';
const SUPABASE_SERVICE_KEY = 'sb_secret_8hELYrjePFK1e2dcMMeppQ_ruQ5cODY';
    // ============================================

    const monClientSupabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

    // Variables globales
    let room_id = null;
    let maClePrivee = null;
    let maClePublique = null;
    let cleSessionAES = null;
    let clePubliqueAutre = null;
    let monNom = null;
    let estAdmin = false;
    let connexionActive = false;

    // Éléments DOM
    const loadingPage = document.getElementById('loading-page');
    const chatContainer = document.getElementById('chat-container');
    const chatMessages = document.getElementById('chat-messages');
    const chatInput = document.getElementById('chat-input');
    const chatSendBtn = document.getElementById('chat-send');
    const statusConnexion = document.getElementById('status-connexion');
    const alarmeOverlay = document.getElementById('alarme-overlay');
    const alarmeText = document.getElementById('alarme-text');
    const sireneAudio = document.getElementById('sirene-audio');

    // ============================================
    // 1. EXTRACTION DU TOKEN DEPUIS L'URL
    // ============================================
    function extraireToken() {
        const urlParams = new URLSearchParams(window.location.search);
        return urlParams.get('token');
    }

    // ============================================
    // 2. VÉRIFICATION DE L'INVITATION
    // ============================================
    async function verifierInvitation(token) {
        if (!token) {
            loadingPage.innerHTML = '<p style="color: var(--accent-red);">Lien d\'invitation invalide.</p>';
            return false;
        }

        // Vérifier si le token existe dans la table invitations
        const { data, error } = await monClientSupabase
            .from('invitations')
            .select('*')
            .eq('token', token)
            .single();

        if (error || !data) {
            loadingPage.innerHTML = '<p style="color: var(--accent-red);">Lien d\'invitation invalide ou expiré.</p>';
            return false;
        }

        // Vérifier si le token est déjà utilisé
        if (data.used) {
            loadingPage.innerHTML = '<p style="color: var(--accent-red);">Ce lien a déjà été utilisé.</p>';
            return false;
        }

        // Vérifier l'expiration
        if (data.expires_at && new Date(data.expires_at) < new Date()) {
            loadingPage.innerHTML = '<p style="color: var(--accent-red);">Ce lien a expiré.</p>';
            return false;
        }

        room_id = data.room_id;
        return true;
    }

    // ============================================
    // 3. REJOINDRE LA ROOM ET CRÉER LA SESSION
    // ============================================
    async function rejoindreRoom() {
        // Générer les clés ECDH
        maClePrivee = await Crypto.generateKeyPair();
        maClePublique = await Crypto.exportPublicKey(maClePrivee);

        // Demander le nom
        let nom = localStorage.getItem('neka_chat_nom');
        if (!nom) {
            nom = prompt('Bienvenue ! Quel est votre nom ?', 'Invité');
        }
        if (!nom || nom.trim() === '') nom = 'Anonyme';
        monNom = nom.trim();
        localStorage.setItem('neka_chat_nom', monNom);

        // Marquer le token comme utilisé
        await monClientSupabase
            .from('invitations')
            .update({ used: true })
            .eq('token', new URLSearchParams(window.location.search).get('token'));

        // Créer l'entrée dans participants
        const { error: errorPart } = await monClientSupabase
            .from('participants')
            .insert([{
                user_id: 'invite_' + room_id,
                room_id: room_id,
                role: 'invite',
                public_key: maClePublique
            }]);

        if (errorPart) {
            console.error('Erreur participant:', errorPart.message);
        }

        // Récupérer la clé publique de l'admin
        const { data: adminData, error: adminError } = await monClientSupabase
            .from('participants')
            .select('public_key')
            .eq('room_id', room_id)
            .eq('role', 'admin')
            .single();

        if (adminError || !adminData) {
            loadingPage.innerHTML = '<p style="color: var(--accent-red);">Aucun admin dans cette session.</p>';
            return false;
        }

        clePubliqueAutre = await Crypto.importPublicKey(adminData.public_key);

        // Échanger les clés et dériver la clé AES
        const secretPartage = await Crypto.deriveSharedSecret(maClePrivee, clePubliqueAutre);
        cleSessionAES = await Crypto.deriveAesKey(secretPartage);

        estAdmin = false;
        return true;
    }

    // ============================================
    // 4. GESTION DU CHAT
    // ============================================
    async function chargerMessages() {
        const { data } = await monClientSupabase
            .from('messages')
            .select('*')
            .eq('room_id', room_id)
            .order('created_at', { ascending: true });

        if (!data) return;

        for (const msg of data) {
            afficherMessage(msg);
        }
    }

    function afficherMessage(msg) {
        // Déchiffrer le message
        const contenuDecrypted = Crypto.decryptMessage(cleSessionAES, msg.content).catch(() => {
            return '[Message indéchiffrable]';
        });

        const div = document.createElement('div');
        div.className = 'chat-message';
        div.setAttribute('data-id', msg.id);

        const senderSpan = document.createElement('span');
        senderSpan.className = 'sender';
        senderSpan.textContent = msg.sender + ' : ';

        const contentSpan = document.createElement('span');
        contentSpan.className = 'content';
        contentSpan.textContent = 'Chargement...';

        div.appendChild(senderSpan);
        div.appendChild(contentSpan);
        chatMessages.appendChild(div);

        // Remplacer le texte chiffré par le texte déchiffré
        contenuDecrypted.then(texte => {
            contentSpan.textContent = texte;
        });

        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    async function envoyerMessage() {
        const contenu = chatInput.value.trim();
        if (!contenu) return;

        // Chiffrer le message
        const contenuChiffre = await Crypto.encryptMessage(cleSessionAES, contenu);

        const payload = {
            content: contenuChiffre,
            sender: monNom,
            room_id: room_id
        };

        const { data, error } = await monClientSupabase
            .from('messages')
            .insert([payload])
            .select();

        if (!error && data && data.length > 0) {
            chatInput.value = '';
        } else {
            alert('Erreur d\'envoi : ' + (error ? error.message : 'inconnue'));
        }
    }

    // ============================================
    // 5. TEMPS RÉEL (Supabase Realtime)
    // ============================================
    function ecouterTempsReel() {
        monClientSupabase
            .channel('room-' + room_id)
            .on('postgres_changes', {
                event: 'INSERT',
                schema: 'public',
                table: 'messages',
                filter: 'room_id=eq.' + room_id
            }, payload => {
                // Ne pas afficher notre propre message (déjà fait par envoyerMessage)
                if (payload.new.sender === monNom && payload.new.created_at === new Date().toISOString()) {
                    // On vérifie si c'est vraiment nous en regardant l'horloge
                    const msgDate = new Date(payload.new.created_at);
                    const now = new Date();
                    if (Math.abs(now - msgDate) < 2000) return;
                }
                afficherMessage(payload.new);
            })
            .on('postgres_changes', {
                event: 'DELETE',
                schema: 'public',
                table: 'messages'
            }, payload => {
                const el = document.querySelector('[data-id="' + payload.old.id + '"]');
                if (el) el.remove();
            })
            .subscribe(status => {
                if (status === 'SUBSCRIBED') {
                    connexionActive = true;
                    statusConnexion.textContent = '🟢 Connecté — Chiffré E2EE';
                    statusConnexion.className = 'status connected';
                }
            });
    }

    // ============================================
    // 6. DÉTECTION D'INTRUSION
    // ============================================
    function detecterIntrusion() {
        // Si un troisième participant rejoint la room → alerte
        monClientSupabase
            .from('participants')
            .select('*')
            .eq('room_id', room_id)
            .then(({ data }) => {
                if (data && data.length > 2) {
                    lancerAlarme();
                }
            });

        // Écouter les ajouts de participants en temps réel
        monClientSupabase
            .channel('participants-' + room_id)
            .on('postgres_changes', {
                event: 'INSERT',
                schema: 'public',
                table: 'participants',
                filter: 'room_id=eq.' + room_id
            }, payload => {
                // Si un 3ème participant arrive
                monClientSupabase
                    .from('participants')
                    .select('*')
                    .eq('room_id', room_id)
                    .then(({ data }) => {
                        if (data && data.length > 2) {
                            lancerAlarme();
                        }
                    });
            })
            .subscribe();
    }

    function lancerAlarme() {
        alarmeOverlay.classList.add('active');
        alarmeText.classList.add('active');
        sireneAudio.volume = 1.0;
        sireneAudio.play().catch(() => {
            console.log('Lecture audio bloquée par le navigateur');
        });
        connexionActive = false;
    }

    function arreterAlarme() {
        alarmeOverlay.classList.remove('active');
        alarmeText.classList.remove('active');
        sireneAudio.pause();
        sireneAudio.currentTime = 0;
    }

    // ============================================
    // 7. DÉCONNEXION / NETTOYAGE
    // ============================================
    async function quitterRoom() {
        // Supprimer notre entrée dans participants
        await monClientSupabase
            .from('participants')
            .delete()
            .eq('room_id', room_id)
            .eq('user_id', 'invite_' + room_id);

        // Supprimer tous les messages de la room
        await monClientSupabase
            .from('messages')
            .delete()
            .eq('room_id', room_id);

        // Déconnecter le canal realtime
        await monClientSupabase.removeChannel(
            monClientSupabase.channel('room-' + room_id)
        );

        // Recharger la page
        window.location.reload();
    }

    // ============================================
    // 8. INITIALISATION
    // ============================================
    async function init() {
        const token = extraireToken();

        // Étape 1 : Vérifier l'invitation
        const invitationValide = await verifierInvitation(token);
        if (!invitationValide) return;

        // Étape 2 : Rejoindre la room
        const roomRejointe = await rejoindreRoom();
        if (!roomRejointe) return;

        // Masquer la page de chargement, afficher le chat
        loadingPage.style.display = 'none';
        chatContainer.style.display = 'flex';

        // Charger les messages existants
        await chargerMessages();

        // Écouter le temps réel
        ecouterTempsReel();

        // Détecter les intrusions
        detecterIntrusion();

        // Événements
        chatSendBtn.addEventListener('click', envoyerMessage);
        chatInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') envoyerMessage();
        });
    }

    // Démarrer
    init();
})();
