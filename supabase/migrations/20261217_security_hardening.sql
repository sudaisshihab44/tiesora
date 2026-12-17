-- ==============================================================================
-- 20261217_security_hardening.sql
-- Security hardening from the 2026-12-17 audit. Idempotent: safe to re-run and
-- safe whichever earlier migration was applied. Function signatures unchanged.
--   1. create_family_with_admin  - cannot hijack an existing family
--   2. bootstrap_family_admin    - caller must be the user AND the family owner
--   3. invitations UPDATE        - admin-only, immutable family/role/email/token
--   4. accept_invitation         - uses auth.uid(), email-bound
--   5. profiles / audit_logs / notifications policies, notify_family_admins
-- ==============================================================================

-- ─── 1. create_family_with_admin ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.create_family_with_admin(
  p_family_id        UUID,
  p_name             TEXT,
  p_description      TEXT    DEFAULT NULL,
  p_privacy_settings JSONB   DEFAULT '{
    "hideLivingDates": false,
    "hideLivingBiographies": false,
    "hidePrivateMemories": false,
    "requireAdminApprovalForEdits": true,
    "isPubliclySearchable": false
  }'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id   UUID := auth.uid();
  v_email     TEXT;
  v_name      TEXT;
  v_owner     UUID;
  v_existing  BOOLEAN := FALSE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'P0001';
  END IF;

  IF p_name IS NULL OR trim(p_name) = '' THEN
    RAISE EXCEPTION 'Family name is required' USING ERRCODE = 'P0001';
  END IF;

  -- An existing family may only be (re)claimed by its own owner (retry-safe).
  SELECT owner_id INTO v_owner FROM public.families WHERE id = p_family_id;
  IF FOUND THEN
    v_existing := TRUE;
    IF v_owner IS DISTINCT FROM v_user_id THEN
      RAISE EXCEPTION 'Family already exists' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT email, display_name INTO v_email, v_name
  FROM public.profiles WHERE id = v_user_id;
  v_email := COALESCE(v_email, '');
  v_name  := COALESCE(v_name, '');

  IF NOT v_existing THEN
    INSERT INTO public.families
      (id, name, description, owner_id, privacy_settings)
    VALUES
      (p_family_id, trim(p_name), p_description, v_user_id, p_privacy_settings);
  END IF;

  -- Reached only for a family the caller just created or already owns.
  INSERT INTO public.family_memberships
    (family_id, user_id, user_email, user_name, role, status)
  VALUES
    (p_family_id, v_user_id, v_email, v_name, 'admin', 'active')
  ON CONFLICT (family_id, user_id) DO UPDATE
    SET role   = 'admin',
        status = 'active';

  RETURN p_family_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_family_with_admin(UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.create_family_with_admin(UUID, TEXT, TEXT, JSONB) TO authenticated;

-- ─── 2. bootstrap_family_admin ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.bootstrap_family_admin(
  p_family_id UUID,
  p_user_id   UUID,
  p_email     TEXT,
  p_name      TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Caller is not the user being bootstrapped'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.families
    WHERE id = p_family_id AND owner_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Family does not exist or caller is not its owner'
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.family_memberships (family_id, user_id, user_email, user_name, role, status)
  VALUES (p_family_id, p_user_id, p_email, p_name, 'admin', 'active')
  ON CONFLICT (family_id, user_id) DO UPDATE
    SET role   = 'admin',
        status = 'active';
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_family_admin(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.bootstrap_family_admin(UUID, UUID, TEXT, TEXT) TO authenticated;

-- ─── 3. invitations: no invitee UPDATE; admin-only, immutable key columns ────
DROP POLICY IF EXISTS "Accept own invitation" ON public.invitations;
DROP POLICY IF EXISTS "Admins can update invitations" ON public.invitations;
CREATE POLICY "Admins can update invitations"
  ON public.invitations FOR UPDATE TO authenticated
  USING      (public.get_user_family_role(family_id) = 'admin')
  WITH CHECK (public.get_user_family_role(family_id) = 'admin');

CREATE OR REPLACE FUNCTION public.invitations_lock_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.family_id IS DISTINCT FROM OLD.family_id
     OR NEW.role   IS DISTINCT FROM OLD.role
     OR NEW.email  IS DISTINCT FROM OLD.email
     OR NEW.token  IS DISTINCT FROM OLD.token THEN
    RAISE EXCEPTION 'Invitation family, role, email and token cannot be changed'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invitations_lock_columns ON public.invitations;
CREATE TRIGGER trg_invitations_lock_columns
  BEFORE UPDATE ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION public.invitations_lock_columns();

-- ─── 4. accept_invitation ────────────────────────────────────────────────────
-- p_user_id is kept only so the signature (and the app) stay unchanged; it is
-- ignored in favour of auth.uid().
CREATE OR REPLACE FUNCTION public.accept_invitation(
  p_token     TEXT,
  p_user_id   UUID,
  p_email     TEXT  DEFAULT '',
  p_user_name TEXT  DEFAULT ''
)
RETURNS TABLE (family_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid        UUID := auth.uid();
  v_auth_email TEXT;
  v_confirmed  TIMESTAMPTZ;
  v_invitation public.invitations%ROWTYPE;
  v_profile    public.profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'P0001';
  END IF;

  SELECT u.email, u.email_confirmed_at INTO v_auth_email, v_confirmed
  FROM auth.users u WHERE u.id = v_uid;

  IF v_auth_email IS NULL OR v_confirmed IS NULL THEN
    RAISE EXCEPTION 'A confirmed email address is required to accept an invitation'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_invitation
  FROM   public.invitations
  WHERE  token       = p_token
    AND  accepted_at IS NULL
    AND  revoked_at  IS NULL
    AND  expires_at  > NOW()
    AND  lower(trim(email)) = lower(trim(v_auth_email))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid, expired, or already-used invitation token'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;

  INSERT INTO public.family_memberships
    (family_id, user_id, user_email, user_name, role, status)
  VALUES (
    v_invitation.family_id,
    v_uid,
    COALESCE(NULLIF(v_profile.email, ''), v_auth_email, ''),
    COALESCE(NULLIF(left(p_user_name, 200), ''), v_profile.display_name, ''),
    v_invitation.role,
    'active'
  )
  ON CONFLICT ON CONSTRAINT family_memberships_family_id_user_id_key
  DO UPDATE SET
    status     = 'active',
    -- never downgrade an existing admin through an invitation
    role       = CASE WHEN public.family_memberships.role = 'admin'
                      THEN 'admin' ELSE EXCLUDED.role END,
    user_email = EXCLUDED.user_email,
    user_name  = EXCLUDED.user_name;

  UPDATE public.invitations
  SET    accepted_at = NOW()
  WHERE  token = p_token;

  RETURN QUERY SELECT v_invitation.family_id;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_invitation(TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.accept_invitation(TEXT, UUID, TEXT, TEXT) TO authenticated;

-- ─── 5. profiles / audit_logs / notifications ────────────────────────────────
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING      (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Block self-service edits of email_verified (spoofable trust flag).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema='public' AND table_name='profiles'
               AND column_name='email_verified') THEN
    CREATE OR REPLACE FUNCTION public.profiles_lock_email_verified()
    RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $f$
    BEGIN
      IF auth.uid() IS NOT NULL
         AND NEW.email_verified IS DISTINCT FROM OLD.email_verified THEN
        NEW.email_verified := OLD.email_verified;
      END IF;
      RETURN NEW;
    END;
    $f$;
    DROP TRIGGER IF EXISTS trg_profiles_lock_email_verified ON public.profiles;
    CREATE TRIGGER trg_profiles_lock_email_verified
      BEFORE UPDATE ON public.profiles
      FOR EACH ROW EXECUTE FUNCTION public.profiles_lock_email_verified();
  END IF;
END $$;

-- Replace any broad FOR ALL notifications policy with own-row policies.
DROP POLICY IF EXISTS "Notifications strictly private to user" ON public.notifications;
CREATE POLICY "Notifications strictly private to user"
  ON public.notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can insert own notifications" ON public.notifications;
CREATE POLICY "Users can insert own notifications"
  ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND family_id IS NOT NULL
    AND public.get_user_family_role(family_id) IS NOT NULL
  );

DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
CREATE POLICY "Users can update own notifications"
  ON public.notifications FOR UPDATE TO authenticated
  USING      (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Audit logs: actor must be the caller and a member of the family.
-- (Restricting to admins would break viewers' own activity entries in the app.)
DROP POLICY IF EXISTS "Members can insert their own audit logs" ON public.audit_logs;
CREATE POLICY "Members can insert their own audit logs"
  ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.get_user_family_role(family_id) IS NOT NULL
  );

-- notify_family_admins: same behaviour, with length caps on free text.
CREATE OR REPLACE FUNCTION public.notify_family_admins(
  p_family_id uuid,
  p_type      text,
  p_title     text,
  p_message   text,
  p_link_tab  text default null,
  p_link_id   text default null
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'P0001';
  END IF;

  IF public.get_user_family_role(p_family_id) IS NULL THEN
    RAISE EXCEPTION 'Not a member of this family' USING ERRCODE = 'P0001';
  END IF;

  IF p_type NOT IN (
    'invitation', 'change_request_submitted', 'change_request_approved',
    'change_request_rejected', 'birthday_reminder', 'event_reminder', 'new_memory'
  ) THEN
    RAISE EXCEPTION 'Invalid notification type: %', p_type USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.notifications
    (user_id, family_id, type, title, message, link_tab, link_id)
  SELECT m.user_id, p_family_id, p_type,
         left(p_title, 200), left(p_message, 1000),
         left(p_link_tab, 100), left(p_link_id, 200)
  FROM public.family_memberships m
  WHERE m.family_id = p_family_id
    AND m.status = 'active'
    AND m.role = 'admin'
    AND m.user_id <> auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.notify_family_admins(uuid, text, text, text, text, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.notify_family_admins(uuid, text, text, text, text, text) TO authenticated;
