
import { createClient } from
'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';

// Informations de ton projet Supabase
export const SUPABASE_URL = 'https://bxayvygrogqaomlfhktq.supabase.co';

export const SUPABASE_KEY = 'sb_publishable_LJPFr1VBJbjgAqjWW7NMZg_caQsDCvg';

// Connexion à Supabase
export const supabase = createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);
