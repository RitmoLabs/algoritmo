create extension if not exists "vector" with schema "public";

create sequence "public"."user_locations_id_seq";


  create table "public"."active_listeners" (
    "user_id" text not null,
    "spotify_refresh_token" text,
    "last_checked" timestamp with time zone default now(),
    "is_listening" boolean default false
      );


alter table "public"."active_listeners" enable row level security;


  create table "public"."fallback_songs" (
    "user_id" text not null,
    "timestamp" timestamp without time zone not null,
    "song_id" text not null,
    "song_name" text not null,
    "artist" text not null,
    "time_of_day_category" text,
    "day_of_week_category" text
      );


alter table "public"."fallback_songs" enable row level security;


  create table "public"."personalized_playlists" (
    "playlist_id" uuid not null default gen_random_uuid(),
    "user_id" text not null,
    "playlist_name" text not null,
    "created_at" timestamp without time zone default CURRENT_TIMESTAMP,
    "last_updated" timestamp without time zone default CURRENT_TIMESTAMP,
    "location_category" text,
    "weather_category" text,
    "time_of_day_category" text,
    "day_of_week_category" text,
    "context_snapshot" jsonb,
    "score" double precision default 0,
    "spotify_playlist_id" text,
    "spotify_playlist_url" text,
    "created_on_spotify" boolean default false,
    "spotify_creation_error" text
      );


alter table "public"."personalized_playlists" enable row level security;


  create table "public"."playlist_songs" (
    "playlist_id" uuid not null,
    "song_id" text not null,
    "user_id" text not null,
    "rank" integer default 0,
    "context_snapshot" jsonb,
    "source" text
      );


alter table "public"."playlist_songs" enable row level security;


  create table "public"."songs" (
    "song_id" text not null,
    "song_name" text,
    "artist" text,
    "m_weight" real,
    "t_weight" real,
    "w_weight" real,
    "r_weight" real,
    "f_weight" real,
    "s_weight" real,
    "u_weight" real,
    "nice_weight" real,
    "gloomy_weight" real,
    "cold_weight" real,
    "home_weight" real,
    "gym_weight" real,
    "commute_weight" real,
    "morning_weight" real,
    "afternoon_weight" real,
    "night_weight" real,
    "user_id" text not null,
    "work_weight" double precision,
    "school_weight" double precision,
    "cafe_weight" double precision,
    "library_weight" double precision,
    "other_weight" double precision
      );


alter table "public"."songs" enable row level security;


  create table "public"."spotify_listening_history" (
    "user_id" text not null,
    "timestamp" timestamp with time zone not null,
    "song_id" text,
    "song_name" text,
    "artist" text,
    "skipped" boolean,
    "replayed" boolean,
    "duration_listened" double precision,
    "location_category" text,
    "weather_category" text,
    "time_of_day_category" text,
    "day_of_week_category" smallint,
    "played" boolean,
    "mood_label" text,
    "id" uuid default gen_random_uuid()
      );


alter table "public"."spotify_listening_history" enable row level security;


  create table "public"."user_locations" (
    "user_id" text not null,
    "location_category" text not null,
    "city" text,
    "timestamp" timestamp with time zone,
    "id" integer not null default nextval('public.user_locations_id_seq'::regclass),
    "temperature" double precision,
    "weather" text,
    "weather_category" text,
    "time_of_day" integer,
    "time_of_day_category" text,
    "day_of_week" text,
    "day_of_week_category" smallint,
    "state" text,
    "latitude" double precision,
    "longitude" double precision
      );


alter table "public"."user_locations" enable row level security;


  create table "public"."users" (
    "id" text not null,
    "timezone" text
      );


alter table "public"."users" enable row level security;

alter sequence "public"."user_locations_id_seq" owned by "public"."user_locations"."id";

CREATE UNIQUE INDEX active_listeners_pkey ON public.active_listeners USING btree (user_id);

CREATE UNIQUE INDEX fallback_songs_pkey ON public.fallback_songs USING btree (user_id, "timestamp", song_id);

CREATE UNIQUE INDEX personalized_playlists_pkey ON public.personalized_playlists USING btree (playlist_id);

CREATE UNIQUE INDEX playlist_songs_pkey ON public.playlist_songs USING btree (playlist_id, song_id, user_id);

CREATE UNIQUE INDEX playlist_songs_unique_triple ON public.playlist_songs USING btree (playlist_id, song_id, user_id);

CREATE UNIQUE INDEX songs_pkey ON public.songs USING btree (song_id, user_id);

CREATE UNIQUE INDEX spotify_listening_history_pkey ON public.spotify_listening_history USING btree (user_id, "timestamp");

CREATE UNIQUE INDEX user_locations_pkey ON public.user_locations USING btree (id);

CREATE UNIQUE INDEX users_pkey ON public.users USING btree (id);

alter table "public"."active_listeners" add constraint "active_listeners_pkey" PRIMARY KEY using index "active_listeners_pkey";

alter table "public"."fallback_songs" add constraint "fallback_songs_pkey" PRIMARY KEY using index "fallback_songs_pkey";

alter table "public"."personalized_playlists" add constraint "personalized_playlists_pkey" PRIMARY KEY using index "personalized_playlists_pkey";

alter table "public"."playlist_songs" add constraint "playlist_songs_pkey" PRIMARY KEY using index "playlist_songs_pkey";

alter table "public"."songs" add constraint "songs_pkey" PRIMARY KEY using index "songs_pkey";

alter table "public"."spotify_listening_history" add constraint "spotify_listening_history_pkey" PRIMARY KEY using index "spotify_listening_history_pkey";

alter table "public"."user_locations" add constraint "user_locations_pkey" PRIMARY KEY using index "user_locations_pkey";

alter table "public"."users" add constraint "users_pkey" PRIMARY KEY using index "users_pkey";

alter table "public"."active_listeners" add constraint "active_listeners_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) not valid;

alter table "public"."active_listeners" validate constraint "active_listeners_user_id_fkey";

alter table "public"."personalized_playlists" add constraint "personalized_playlists_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) not valid;

alter table "public"."personalized_playlists" validate constraint "personalized_playlists_user_id_fkey";

alter table "public"."playlist_songs" add constraint "playlist_songs_playlist_id_fkey" FOREIGN KEY (playlist_id) REFERENCES public.personalized_playlists(playlist_id) ON DELETE CASCADE not valid;

alter table "public"."playlist_songs" validate constraint "playlist_songs_playlist_id_fkey";

alter table "public"."playlist_songs" add constraint "playlist_songs_song_user_fkey" FOREIGN KEY (song_id, user_id) REFERENCES public.songs(song_id, user_id) ON DELETE CASCADE not valid;

alter table "public"."playlist_songs" validate constraint "playlist_songs_song_user_fkey";

alter table "public"."playlist_songs" add constraint "playlist_songs_unique_triple" UNIQUE using index "playlist_songs_unique_triple";

alter table "public"."playlist_songs" add constraint "playlist_songs_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE not valid;

alter table "public"."playlist_songs" validate constraint "playlist_songs_user_id_fkey";

alter table "public"."songs" add constraint "songs_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) not valid;

alter table "public"."songs" validate constraint "songs_user_id_fkey";

alter table "public"."spotify_listening_history" add constraint "spotify_listening_history_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) not valid;

alter table "public"."spotify_listening_history" validate constraint "spotify_listening_history_user_id_fkey";

alter table "public"."user_locations" add constraint "user_locations_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) not valid;

alter table "public"."user_locations" validate constraint "user_locations_user_id_fkey";

grant delete on table "public"."active_listeners" to "anon";

grant insert on table "public"."active_listeners" to "anon";

grant references on table "public"."active_listeners" to "anon";

grant select on table "public"."active_listeners" to "anon";

grant trigger on table "public"."active_listeners" to "anon";

grant truncate on table "public"."active_listeners" to "anon";

grant update on table "public"."active_listeners" to "anon";

grant delete on table "public"."active_listeners" to "authenticated";

grant insert on table "public"."active_listeners" to "authenticated";

grant references on table "public"."active_listeners" to "authenticated";

grant select on table "public"."active_listeners" to "authenticated";

grant trigger on table "public"."active_listeners" to "authenticated";

grant truncate on table "public"."active_listeners" to "authenticated";

grant update on table "public"."active_listeners" to "authenticated";

grant delete on table "public"."active_listeners" to "service_role";

grant insert on table "public"."active_listeners" to "service_role";

grant references on table "public"."active_listeners" to "service_role";

grant select on table "public"."active_listeners" to "service_role";

grant trigger on table "public"."active_listeners" to "service_role";

grant truncate on table "public"."active_listeners" to "service_role";

grant update on table "public"."active_listeners" to "service_role";

grant delete on table "public"."fallback_songs" to "anon";

grant insert on table "public"."fallback_songs" to "anon";

grant references on table "public"."fallback_songs" to "anon";

grant select on table "public"."fallback_songs" to "anon";

grant trigger on table "public"."fallback_songs" to "anon";

grant truncate on table "public"."fallback_songs" to "anon";

grant update on table "public"."fallback_songs" to "anon";

grant delete on table "public"."fallback_songs" to "authenticated";

grant insert on table "public"."fallback_songs" to "authenticated";

grant references on table "public"."fallback_songs" to "authenticated";

grant select on table "public"."fallback_songs" to "authenticated";

grant trigger on table "public"."fallback_songs" to "authenticated";

grant truncate on table "public"."fallback_songs" to "authenticated";

grant update on table "public"."fallback_songs" to "authenticated";

grant delete on table "public"."fallback_songs" to "service_role";

grant insert on table "public"."fallback_songs" to "service_role";

grant references on table "public"."fallback_songs" to "service_role";

grant select on table "public"."fallback_songs" to "service_role";

grant trigger on table "public"."fallback_songs" to "service_role";

grant truncate on table "public"."fallback_songs" to "service_role";

grant update on table "public"."fallback_songs" to "service_role";

grant delete on table "public"."personalized_playlists" to "anon";

grant insert on table "public"."personalized_playlists" to "anon";

grant references on table "public"."personalized_playlists" to "anon";

grant select on table "public"."personalized_playlists" to "anon";

grant trigger on table "public"."personalized_playlists" to "anon";

grant truncate on table "public"."personalized_playlists" to "anon";

grant update on table "public"."personalized_playlists" to "anon";

grant delete on table "public"."personalized_playlists" to "authenticated";

grant insert on table "public"."personalized_playlists" to "authenticated";

grant references on table "public"."personalized_playlists" to "authenticated";

grant select on table "public"."personalized_playlists" to "authenticated";

grant trigger on table "public"."personalized_playlists" to "authenticated";

grant truncate on table "public"."personalized_playlists" to "authenticated";

grant update on table "public"."personalized_playlists" to "authenticated";

grant delete on table "public"."personalized_playlists" to "service_role";

grant insert on table "public"."personalized_playlists" to "service_role";

grant references on table "public"."personalized_playlists" to "service_role";

grant select on table "public"."personalized_playlists" to "service_role";

grant trigger on table "public"."personalized_playlists" to "service_role";

grant truncate on table "public"."personalized_playlists" to "service_role";

grant update on table "public"."personalized_playlists" to "service_role";

grant delete on table "public"."playlist_songs" to "anon";

grant insert on table "public"."playlist_songs" to "anon";

grant references on table "public"."playlist_songs" to "anon";

grant select on table "public"."playlist_songs" to "anon";

grant trigger on table "public"."playlist_songs" to "anon";

grant truncate on table "public"."playlist_songs" to "anon";

grant update on table "public"."playlist_songs" to "anon";

grant delete on table "public"."playlist_songs" to "authenticated";

grant insert on table "public"."playlist_songs" to "authenticated";

grant references on table "public"."playlist_songs" to "authenticated";

grant select on table "public"."playlist_songs" to "authenticated";

grant trigger on table "public"."playlist_songs" to "authenticated";

grant truncate on table "public"."playlist_songs" to "authenticated";

grant update on table "public"."playlist_songs" to "authenticated";

grant delete on table "public"."playlist_songs" to "service_role";

grant insert on table "public"."playlist_songs" to "service_role";

grant references on table "public"."playlist_songs" to "service_role";

grant select on table "public"."playlist_songs" to "service_role";

grant trigger on table "public"."playlist_songs" to "service_role";

grant truncate on table "public"."playlist_songs" to "service_role";

grant update on table "public"."playlist_songs" to "service_role";

grant delete on table "public"."songs" to "anon";

grant insert on table "public"."songs" to "anon";

grant references on table "public"."songs" to "anon";

grant select on table "public"."songs" to "anon";

grant trigger on table "public"."songs" to "anon";

grant truncate on table "public"."songs" to "anon";

grant update on table "public"."songs" to "anon";

grant delete on table "public"."songs" to "authenticated";

grant insert on table "public"."songs" to "authenticated";

grant references on table "public"."songs" to "authenticated";

grant select on table "public"."songs" to "authenticated";

grant trigger on table "public"."songs" to "authenticated";

grant truncate on table "public"."songs" to "authenticated";

grant update on table "public"."songs" to "authenticated";

grant delete on table "public"."songs" to "service_role";

grant insert on table "public"."songs" to "service_role";

grant references on table "public"."songs" to "service_role";

grant select on table "public"."songs" to "service_role";

grant trigger on table "public"."songs" to "service_role";

grant truncate on table "public"."songs" to "service_role";

grant update on table "public"."songs" to "service_role";

grant delete on table "public"."spotify_listening_history" to "anon";

grant insert on table "public"."spotify_listening_history" to "anon";

grant references on table "public"."spotify_listening_history" to "anon";

grant select on table "public"."spotify_listening_history" to "anon";

grant trigger on table "public"."spotify_listening_history" to "anon";

grant truncate on table "public"."spotify_listening_history" to "anon";

grant update on table "public"."spotify_listening_history" to "anon";

grant delete on table "public"."spotify_listening_history" to "authenticated";

grant insert on table "public"."spotify_listening_history" to "authenticated";

grant references on table "public"."spotify_listening_history" to "authenticated";

grant select on table "public"."spotify_listening_history" to "authenticated";

grant trigger on table "public"."spotify_listening_history" to "authenticated";

grant truncate on table "public"."spotify_listening_history" to "authenticated";

grant update on table "public"."spotify_listening_history" to "authenticated";

grant delete on table "public"."spotify_listening_history" to "service_role";

grant insert on table "public"."spotify_listening_history" to "service_role";

grant references on table "public"."spotify_listening_history" to "service_role";

grant select on table "public"."spotify_listening_history" to "service_role";

grant trigger on table "public"."spotify_listening_history" to "service_role";

grant truncate on table "public"."spotify_listening_history" to "service_role";

grant update on table "public"."spotify_listening_history" to "service_role";

grant delete on table "public"."user_locations" to "anon";

grant insert on table "public"."user_locations" to "anon";

grant references on table "public"."user_locations" to "anon";

grant select on table "public"."user_locations" to "anon";

grant trigger on table "public"."user_locations" to "anon";

grant truncate on table "public"."user_locations" to "anon";

grant update on table "public"."user_locations" to "anon";

grant delete on table "public"."user_locations" to "authenticated";

grant insert on table "public"."user_locations" to "authenticated";

grant references on table "public"."user_locations" to "authenticated";

grant select on table "public"."user_locations" to "authenticated";

grant trigger on table "public"."user_locations" to "authenticated";

grant truncate on table "public"."user_locations" to "authenticated";

grant update on table "public"."user_locations" to "authenticated";

grant delete on table "public"."user_locations" to "service_role";

grant insert on table "public"."user_locations" to "service_role";

grant references on table "public"."user_locations" to "service_role";

grant select on table "public"."user_locations" to "service_role";

grant trigger on table "public"."user_locations" to "service_role";

grant truncate on table "public"."user_locations" to "service_role";

grant update on table "public"."user_locations" to "service_role";

grant delete on table "public"."users" to "anon";

grant insert on table "public"."users" to "anon";

grant references on table "public"."users" to "anon";

grant select on table "public"."users" to "anon";

grant trigger on table "public"."users" to "anon";

grant truncate on table "public"."users" to "anon";

grant update on table "public"."users" to "anon";

grant delete on table "public"."users" to "authenticated";

grant insert on table "public"."users" to "authenticated";

grant references on table "public"."users" to "authenticated";

grant select on table "public"."users" to "authenticated";

grant trigger on table "public"."users" to "authenticated";

grant truncate on table "public"."users" to "authenticated";

grant update on table "public"."users" to "authenticated";

grant delete on table "public"."users" to "service_role";

grant insert on table "public"."users" to "service_role";

grant references on table "public"."users" to "service_role";

grant select on table "public"."users" to "service_role";

grant trigger on table "public"."users" to "service_role";

grant truncate on table "public"."users" to "service_role";

grant update on table "public"."users" to "service_role";


  create policy "Users can only access own listener data"
  on "public"."active_listeners"
  as permissive
  for all
  to public
using (((auth.uid())::text = user_id));



  create policy "Users can only access own fallback songs"
  on "public"."fallback_songs"
  as permissive
  for all
  to public
using (((auth.uid())::text = user_id));



  create policy "Users can only access own playlists"
  on "public"."personalized_playlists"
  as permissive
  for all
  to public
using (((auth.uid())::text = user_id));



  create policy "Users can only access own playlist songs"
  on "public"."playlist_songs"
  as permissive
  for all
  to public
using (((auth.uid())::text = user_id));



  create policy "Users can only access own songs"
  on "public"."songs"
  as permissive
  for all
  to public
using (((auth.uid())::text = user_id));



  create policy "Allow authenticated users to insert"
  on "public"."spotify_listening_history"
  as permissive
  for insert
  to authenticated, service_role
with check (true);



  create policy "Users can only access own listening history"
  on "public"."spotify_listening_history"
  as permissive
  for all
  to public
using (((auth.uid())::text = user_id));



  create policy "Allow anyone to insert"
  on "public"."user_locations"
  as permissive
  for insert
  to public
with check (true);



  create policy "Users can only access own locations"
  on "public"."user_locations"
  as permissive
  for all
  to public
using (((auth.uid())::text = user_id));



  create policy "Users can only access own data"
  on "public"."users"
  as permissive
  for all
  to public
using (((auth.uid())::text = id));


CREATE TRIGGER "WeatherTimeDayCategorization" AFTER INSERT OR UPDATE ON public.user_locations FOR EACH ROW EXECUTE FUNCTION supabase_functions.http_request('https://fxhpmggypwcabcodlywk.supabase.co/functions/v1/update_user_locations', 'POST', '{"Content-type":"application/json"}', '{}', '5000');


