(function(){
  "use strict";

  function merge(base, local, remote){
    const prior = new Map(base.bookmarks.map(bookmark => [bookmark.id, bookmark]));
    const current = new Map(local.bookmarks.map(bookmark => [bookmark.id, bookmark]));
    const result = new Map(remote.bookmarks.map(bookmark => [bookmark.id, bookmark]));
    for(const id of prior.keys()){
      if(!current.has(id)) result.delete(id);
    }
    for(const [id, bookmark] of current){
      const before = prior.get(id);
      const latest = result.get(id);
      if(!before){
        result.set(id, bookmark);
      } else if(latest){
        const changes = Object.fromEntries(Object.entries(bookmark).filter(([key, value]) =>
          JSON.stringify(value) !== JSON.stringify(before[key])));
        result.set(id, { ...latest, ...changes });
      }
    }

    const bookmarks = [...result.values()];
    const localFoldersChanged = JSON.stringify(local.categories) !== JSON.stringify(base.categories);
    const removedFolders = new Set(base.categories.filter(folder => !local.categories.includes(folder)));
    const folders = localFoldersChanged
      ? [...local.categories.filter(folder => !base.categories.includes(folder) || remote.categories.includes(folder)),
         ...remote.categories.filter(folder => !removedFolders.has(folder))]
      : remote.categories;
    return { bookmarks, categories: [...new Set([...folders, ...bookmarks.map(bookmark => bookmark.category)])] };
  }

  function connect(config){
    if(!config?.url || !config.publishableKey) return null;
    const ready = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
      script.onload = () => {
        try { resolve(window.supabase.createClient(config.url, config.publishableKey)); }
        catch(error){ reject(error); }
      };
      script.onerror = () => reject(new Error("Cloud client unavailable. Reload to retry."));
      document.head.appendChild(script);
    });

    return {
      async user(){
        const client = await ready;
        const { data, error } = await client.auth.getSession();
        if(error) throw error;
        return data.session?.user || null;
      },
      async sendLink(email, redirect){
        const client = await ready;
        const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } });
        if(error) throw error;
      },
      async signOut(){
        const client = await ready;
        const { error } = await client.auth.signOut({ scope: "local" });
        if(error) throw error;
      },
      async read(userId){
        const client = await ready;
        const { data, error } = await client.from("bookmark_catalogs").select("catalog, revision")
          .eq("owner_id", userId).maybeSingle();
        if(error) throw error;
        return data;
      },
      async write(userId, previous, catalog){
        const client = await ready;
        const table = client.from("bookmark_catalogs");
        if(!previous){
          const { error } = await table.insert({ owner_id: userId, catalog, revision: 1 });
          if(error?.code === "23505") return false;
          if(error) throw error;
          return true;
        }
        const { data, error } = await table.update({ catalog, revision: previous.revision + 1 })
          .eq("owner_id", userId).eq("revision", previous.revision).select("revision").maybeSingle();
        if(error) throw error;
        return !!data;
      }
    };
  }

  window.BookEdCloud = { connect, merge };
})();
