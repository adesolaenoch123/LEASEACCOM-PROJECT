/**
 * LeaseAccom hybrid data layer — Supabase first, local fallback.
 */
(function (global) {
  function hasSb() {
    return !!(global.leaseaccomSupabase && global.leaseaccomSupabase.from);
  }

  async function getSessionUser() {
    if (!hasSb()) return null;
    try {
      const { data, error } = await global.leaseaccomSupabase.auth.getUser();
      if (error || !data?.user) return null;
      return data.user;
    } catch (e) {
      return null;
    }
  }

  async function getProfile(userId) {
    if (!hasSb() || !userId) return null;
    try {
      const { data, error } = await global.leaseaccomSupabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .maybeSingle();
      if (error) return null;
      return data;
    } catch (e) {
      return null;
    }
  }

  function toLegacyUser(authUser, profile) {
    if (!authUser) return null;
    const p = profile || {};
    const verificationStatus = p.verification_status || "unverified";
    return {
      id: authUser.id,
      email: authUser.email,
      name: p.full_name || p.name || authUser.user_metadata?.full_name || "",
      phone: p.phone || authUser.user_metadata?.phone || "",
      accountType: p.account_type || authUser.user_metadata?.account_type || "tenant",
      verificationStatus,
      ownerVerificationStatus: verificationStatus,
      verification_status: verificationStatus,
      verified: verificationStatus === "verified",
      verifiedAt: null,
      verified_at: null,
      plan: p.plan || p.subscription_plan,
      subscriptionPlan: p.subscription_plan || p.plan,
      promoType: p.promo_type || null,
      promoEndsAt: p.promo_ends_at || null,
      avatar: p.avatar_url || "",
      properties: []
    };
  }

  async function syncLegacySession() {
    const authUser = await getSessionUser();
    if (!authUser) return null;
    const profile = await getProfile(authUser.id);
    const legacy = toLegacyUser(authUser, profile);
    try {
      localStorage.setItem("leaseaccomCurrentUser", JSON.stringify(legacy));
      localStorage.setItem("leasehubCurrentUser", JSON.stringify(legacy));
    } catch (e) {}
    return legacy;
  }

  function getPublicListingStatus(row) {
    const verification = String(row.verification_status || row.verificationStatus || "").toLowerCase();
    const listing = String(row.listing_status || row.listingStatus || "").toLowerCase();
    const availability = String(row.availability_status || row.availabilityStatus || "available").toLowerCase();
    if (availability !== "available") return null;
    if (verification === "rejected" || listing === "rejected") return null;
    if (verification === "approved" || ["approved", "live", "active"].indexOf(listing) !== -1) return "approved";
    return null;
  }

  function mapPropertyRow(row) {
    const images = Array.isArray(row.images) ? row.images : [];
    const publicStatus = getPublicListingStatus(row);
    const verification = String(row.verification_status || row.verificationStatus || "pending").toLowerCase();
    const listing = String(row.listing_status || row.listingStatus || verification).toLowerCase();
    return {
      id: row.id,
      title: row.title,
      type: row.type || row.property_type,
      location: row.location,
      city: row.city,
      state: row.state || "",
      lat: row.lat != null ? row.lat : row.latitude,
      latitude: row.latitude != null ? row.latitude : row.lat,
      lng: row.lng != null ? row.lng : row.longitude,
      longitude: row.longitude != null ? row.longitude : row.lng,
      price: Number(row.price) || 0,
      period: row.period || "year",
      serviceCharge: row.service_charge,
      cautionFee: row.caution_fee,
      agencyFee: row.agency_fee,
      legalFee: row.legal_fee,
      otherFees: row.other_fees,
      purpose: row.purpose,
      availabilityStatus: row.availability_status || "available",
      description: row.description || "",
      bedrooms: row.bedrooms,
      bathrooms: row.bathrooms,
      listingStatus: publicStatus ? "live" : listing,
      verificationStatus: publicStatus ? "approved" : verification,
      verified: !!publicStatus,
      ownerVerified: true,
      image: row.cover_image || row.image || images[0] || "",
      images: images.length ? images : [row.cover_image || row.image].filter(Boolean),
      videos: Array.isArray(row.videos) ? row.videos : [],
      ownerId: row.owner_id,
      ownerName: row.owner_name || "LeaseAccom Owner",
      amenities: row.amenities || []
    };
  }

  async function fetchLiveProperties() {
    if (!hasSb()) return null;
    try {
      // Prefer listing_status=live; also accept verification_status=approved
      let { data, error } = await global.leaseaccomSupabase
        .from("properties")
        .select("*")
        .or("verification_status.eq.approved,listing_status.in.(approved,live,active)")
        .order("updated_at", { ascending: false });

      if (error) {
        // Fallback older schema
        const res2 = await global.leaseaccomSupabase
          .from("properties")
          .select("*")
          .eq("verification_status", "approved")
          .order("created_at", { ascending: false });
        if (res2.error) {
          console.warn("LeaseAccom properties:", error.message || res2.error.message);
          return null;
        }
        data = res2.data;
      }
      return (data || []).filter(function (row) {
        return !!getPublicListingStatus(row);
      }).map(mapPropertyRow);
    } catch (e) {
      return null;
    }
  }

  async function fetchOwnerProperties(ownerId) {
    if (!hasSb() || !ownerId) return null;
    try {
      const { data, error } = await global.leaseaccomSupabase
        .from("properties")
        .select("*")
        .eq("owner_id", ownerId)
        .order("updated_at", { ascending: false });
      if (error) {
        console.warn("Owner properties:", error.message);
        return null;
      }
      return (data || []).map(mapPropertyRow);
    } catch (e) {
      return null;
    }
  }

  /**
   * Insert listing into Supabase. Images as data URLs may be large —
   * we Property Page  cover + up to 12 images; Storage can replace this later.
   */
  async function createProperty(payload) {
    if (!hasSb()) return { ok: false, offline: true };

    const user = await getSessionUser();
    if (!user) return { ok: false, error: "Not signed in to Supabase" };

    const images = Array.isArray(payload.images) ? payload.images.slice(0, 12) : [];
    const cover = payload.image || images[0] || "";

    // Align with both column naming styles used in the project
    const row = {
      id: String(payload.id || Date.now()),
      owner_id: user.id,
      owner_name: payload.ownerName || "",
      title: payload.title,
      type: payload.type,
      purpose: payload.purpose || null,
      state: payload.state || null,
      city: payload.city || null,
      location: payload.location || "",
      price: Number(payload.price) || 0,
      period: payload.period || "year",
      bedrooms: payload.bedrooms != null ? Number(payload.bedrooms) : null,
      bathrooms: payload.bathrooms != null ? Number(payload.bathrooms) : null,
      description: payload.description || "",
      amenities: payload.amenities || [],
      images: images,
      cover_image: cover,
      image: cover,
      service_charge: payload.serviceCharge != null ? Number(payload.serviceCharge) : null,
      caution_fee: payload.cautionFee != null ? Number(payload.cautionFee) : null,
      agency_fee: payload.agencyFee != null ? Number(payload.agencyFee) : 0,
      legal_fee: payload.legalFee != null ? Number(payload.legalFee) : 0,
      other_fees: payload.otherFees != null ? Number(payload.otherFees) : 0,
      listing_status: "pending",
      verification_status: "pending",
      updated_at: new Date().toISOString()
    };

    const { data, error } = await global.leaseaccomSupabase
      .from("properties")
      .insert(row)
      .select()
      .maybeSingle();

    if (error) {
      // Retry minimal columns if schema is stricter
      const minimal = {
        id: row.id,
        owner_id: row.owner_id,
        title: row.title,
        type: row.type,
        location: row.location,
        city: row.city,
        price: row.price,
        description: row.description,
        images: row.images,
        verification_status: "pending"
      };
      const res2 = await global.leaseaccomSupabase.from("properties").insert(minimal).select().maybeSingle();
      if (res2.error) return { ok: false, error: error.message || res2.error.message };
      return { ok: true, data: res2.data, mapped: mapPropertyRow(res2.data || minimal) };
    }

    return { ok: true, data, mapped: data ? mapPropertyRow(data) : mapPropertyRow(row) };
  }

  async function createViewing(payload) {
    const user = await getSessionUser();
    if (!hasSb() || !user) return { ok: false, offline: true };
    const { data, error } = await global.leaseaccomSupabase
      .from("viewings")
      .insert({
        property_id: String(payload.propertyId),
        tenant_id: user.id,
        owner_id: payload.ownerId,
        status: "requested",
        viewing_date: payload.viewingDate || null,
        message: payload.message || null
      })
      .select()
      .maybeSingle();
    if (error) return { ok: false, error: error.message };
    return { ok: true, data };
  }

  global.LeaseAccomData = {
    getSessionUser,
    getProfile,
    syncLegacySession,
    fetchLiveProperties,
    fetchOwnerProperties,
    createProperty,
    createViewing,
    toLegacyUser,
    getPublicListingStatus,
    mapPropertyRow,
    hasSupabase: hasSb
  };
})(window);
