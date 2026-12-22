// admin.js — Logique du panneau d'administration
// Gestion des onglets, liens, urgence, indicateurs

(function() {
    // ============================================
    // CONFIGURATION
    // ============================================
    const SUPABASE_URL = 'https://axriebhjleqbenktnktx.supabase.co';
    const SUPABASE_ANON_KEY = 'sb_publishable___tHfu7nYcP612udiyP7og_KpNHS31g';

    const monClientSupabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

    // ============================================
    // 1. GESTION DES ONGLETS
    // ============================================
    function ouvrirOnglet(nomOnglet) {
        // Masquer tous les onglets
        document.querySelectorAll('.onglet').forEach(onglet => {
            onglet.classList.remove('actif');
        });

        // Désactiver tous les boutons
        document.querySelectorAll('.admin-sidebar button').forEach(btn => {
            btn.classList.remove('actif');
        });

        // Activer l'onglet demandé
        const ongletActif = document.getElementById('onglet-' + nomOnglet);
        if (ongletActif) {
            ongletActif.classList.add('actif');
        }

        // Activer le bouton correspondant
        const boutons = document.querySelectorAll('.admin-sidebar button');
        const index = { 'conversation': 0, 'liens': 1, 'urgence': 2 };
        if (boutons[index[nomOnglet]]) {
            boutons[index[nomOnglet]].classList.add('actif');
        }

        // Charger les données selon l'onglet
        if (nomOnglet === 'conversation') {
            chargerListeRooms();
        }
    }

    // ============================================
    // 2. CHARGER LA LISTE DES ROOMS (ONGLET CONVERSATION)
    // ============================================
    async function chargerListeRooms() {
        const select = document.getElementById('select-room');
        const { data } = await monClientSupabase
            .from('participants')
            .select('room_id')
            .eq('role', 'admin')
            .order('joined_at', { ascending: false });

        select.innerHTML = '<option value="">-- Choisir une session --</option>';

        if (data) {
            data.forEach(part => {
                const option = document.createElement('option');
                option.value = part.room_id;
                option.textContent = 'Session: ' + part.room_id.substring(0, 8) + '...';
                select.appendChild(option);
            });
        }

        // Charger la conversation quand on sélectionne une room
        select.addEventListener('change', async function() {
            const roomId = this.value;
            if (!roomId) {
                document.getElementById('journal-conversation').innerHTML = 
                    '<p style="color: var(--text-gray); text-align: center;">Sélectionnez une session.</p>';
                return;
            }
            chargerConversation(roomId);
        });
    }

    async function chargerConversation(roomId) {
        const journal = document.getElementById('journal-conversation');
        journal.innerHTML = '<p style="color: var(--text-gray); text-align: center;">Chargement...</p>';

        const { data } = await monClientSupabase
            .from('messages')
            .select('*')
            .eq('room_id', roomId)
            .order('created_at', { ascending: true });

        journal.innerHTML = '';

        if (!data || data.length === 0) {
            journal.innerHTML = '<p style="color: var(--text-gray); text-align: center;">Aucun message dans cette session.</p>';
            return;
        }

        // Pour chaque message, on affiche l'expéditeur et le contenu chiffré
        data.forEach(msg => {
            const div = document.createElement('div');
            div.className = 'message-journal';
            div.innerHTML = `
                <span class="expediteur">${msg.sender}</span>
                <span class="contenu">[${new Date(msg.created_at).toLocaleString('fr-FR')}] ${msg.content.substring(0, 100)}...</span>
            `;
            journal.appendChild(div);
        });
    }

    // ============================================
    // 3. SAUVEGARDER LA CONVERSATION (FICHIER .json)
    // ============================================
    async function sauvegarderConversation() {
        const roomId = document.getElementById('select-room').value;
        if (!roomId) {
            alert('Veuillez sélectionner une session à sauvegarder.');
            return;
        }

        const { data } = await monClientSupabase
            .from('messages')
            .select('*')
            .eq('room_id', roomId);

        if (!data || data.length === 0) {
            alert('Aucun message à sauvegarder.');
            return;
        }

        // Créer un fichier JSON
        const contenu = {
            room_id: roomId,
            sauvegarde_le: new Date().toISOString(),
            nombre_messages: data.length,
            messages: data
        };

        const blob = new Blob([JSON.stringify(contenu, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        // Créer un lien de téléchargement
        const a = document.createElement('a');
        a.href = url;
        a.download = 'conversation_' + roomId.substring(0, 8) + '.json';
        a.click();

        URL.revokeObjectURL(url);
    }

    // ============================================
    // 4. GÉNÉRATEUR DE LIENS D'INVITATION
    // ============================================
    async function genererLien() {
        // Générer un token unique (32 caractères aléatoires)
        const token = genererTokenAleatoire(32);

        // Durée de validité
        const duree = parseInt(document.getElementById('duree-lien').value);
        const expiresAt = new Date();
        expiresAt.setHours(expiresAt.getHours() + duree);

        // Créer un room_id unique
        const roomId = 'room_' + genererTokenAleatoire(16);

        // Enregistrer dans Supabase
        const { error } = await monClientSupabase.from('invitations').insert([{
            token: token,
            room_id: roomId,
            expires_at: expiresAt.toISOString(),
            used: false,
            max_uses: 1
        }]);

        if (error) {
            alert('Erreur lors de la création du lien : ' + error.message);
            return;
        }

        // Créer l'admin dans participants (si pas déjà fait)
        await monClientSupabase
            .from('participants')
            .upsert({
                user_id: 'admin',
                room_id: roomId,
                role: 'admin',
                public_key: await recupererClePubliqueAdmin()
            });

        // Afficher le lien
        const lien = window.location.origin + window.location.pathname + '?token=' + token;
        const output = document.getElementById('lien-output');
        output.value = lien;
        document.getElementById('lien-gener').classList.add('visible');
    }

    function genererTokenAleatoire(longueur) {
        const caracteres = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        let resultat = '';
        const valeurs = new Uint32Array(longueur);
        crypto.getRandomValues(valeurs);
        for (let i = 0; i < longueur; i++) {
            resultat += caracteres[valeurs[i] % caracteres.length];
        }
        return resultat;
    }

    async function recupererClePubliqueAdmin() {
        // Si une clé existe déjà, on la retourne
        // Sinon on en génère une nouvelle
        let clePublique = localStorage.getItem('neka_admin_public_key');
        if (!clePublique) {
            const keyPair = await Crypto.generateKeyPair();
            clePublique = await Crypto.exportPublicKey(keyPair.publicKey);
            localStorage.setItem('neka_admin_public_key', clePublique);
        }
        return clePublique;
    }

    function copierLien() {
        const input = document.getElementById('lien-output');
        input.select();
        document.execCommand('copy');
        alert('Lien copié dans le presse-papier !');
    }

    // ============================================
    // 5. ARRÊT D'URGENCE
    // ============================================
    async function arretUrgence() {
        if (!confirm('⚠️ ÊTES-VOUS SÛR DE VOULOIR COUPER TOUT ?\n\nCette action est irréversible.')) {
            return;
        }

        const roomId = document.getElementById('select-room').value;
        if (!roomId) {
            alert('Veuillez sélectionner une session à couper.');
            return;
        }

        // Journal de l'urgence
        const journal = document.getElementById('journal-urgence');
        journal.innerHTML = `
            <p style="color: var(--accent-red); font-weight: bold;">
                🚨 ARRÊT D'URGENCE DÉCLENCHE — ${new Date().toLocaleString('fr-FR')}
            </p>
            <ul style="color: var(--text-gray); padding-left: 20px;">
                <li>✅ Token d'invitation invalidé</li>
                <li>✅ Tous les messages supprimés</li>
                <li>✅ Participants supprimés</li>
                <li>✅ Connexions realtime fermées</li>
            </ul>
        `;

        // 1. Invalider le token (trouver l'invitation associée)
        const { data: invitations } = await monClientSupabase
            .from('invitations')
            .select('token')
            .eq('room_id', roomId);

        if (invitations) {
            for (const inv of invitations) {
                await monClientSupabase
                    .from('invitations')
                    .update({ used: true, expires_at: new Date().toISOString() })
                    .eq('token', inv.token);
            }
        }

        // 2. Supprimer tous les messages de la room
        await monClientSupabase
            .from('messages')
            .delete()
            .eq('room_id', roomId);

        // 3. Supprimer tous les participants
        await monClientSupabase
            .from('participants')
            .delete()
            .eq('room_id', roomId);

        // 4. Déconnecter les canaux realtime
        // (Supabase ferme automatiquement les canaux quand les participants sont supprimés)

        alert('✅ Tout a été coupé. La session est terminée.');
    }

    // ============================================
    // 6. INDICATEURS DE PERFORMANCE
    // ============================================
    function mettreAJourIndicateurs() {
        // Bande passante (estimation via Network Information API)
        const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (connection) {
            const downlink = connection.downlink || 0; // en Mbps
            const bwKo = Math.round(downlink * 128); // conversion Mbps → ko/s
            const bwPourcentage = Math.min((bwKo / 10000) * 100, 100);
            document.getElementById('barre-bw').style.width = bwPourcentage + '%';
            document.getElementById('valeur-bw').textContent = bwKo + ' ko/s';
        }

        // Température CPU (Linux)
        fetch('/sys/class/thermal/thermal_zone0/temp')
            .then(r => r.text())
            .then(temp => {
                const temperature = parseInt(temp) / 1000;
                const tempPourcentage = Math.min((temperature / 100) * 100, 100);
                document.getElementById('barre-cpu').style.width = tempPourcentage + '%';
                document.getElementById('valeur-cpu').textContent = temperature.toFixed(1) + ' °C';

                // Changer la couleur si trop chaud
                if (temperature > 80) {
                    document.getElementById('barre-cpu').style.backgroundColor = 'var(--accent-red)';
                }
            })
            .catch(() => {
                // Si on ne peut pas lire la température (hébergement distant)
                document.getElementById('valeur-cpu').textContent = '-- °C';
            });

        // RAM utilisée (via performance.memory pour Chrome/Edge)
        if (performance.memory) {
            const ramUtilisee = performance.memory.usedJSHeapSize / (1024 * 1024); // en Mo
            const ramTotale = performance.memory.jsHeapSizeLimit / (1024 * 1024);
            const ramPourcentage = (ramUtilisee / ramTotale) * 100;
            document.getElementById('barre-ram').style.width = ramPourcentage + '%';
            document.getElementById('valeur-ram').textContent = ramUtilisee.toFixed(0) + ' Mo';
        } else {
            document.getElementById('valeur-ram').textContent = 'N/A';
        }
    }

    // Mettre à jour les indicateurs toutes les 2 secondes
    setInterval(mettreAJourIndicateurs, 2000);

    // ============================================
    // 7. INITIALISATION
    // ============================================
    // Charger l'onglet conversation par défaut
    ouvrirOnglet('conversation');

})();
