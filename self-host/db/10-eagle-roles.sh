#!/bin/sh
# Runs once, when the postgres:18 container first creates its data folder (docker-entrypoint-initdb.d).
# The two roles the migrations expect: eagleeye_owner logs in, owns the schema and runs migrations; eagle_app serves
# requests under row-level security (the server switches to it per request). Neither is a superuser.
# upwork, fleetops and nova_eagleeye are the hosted deployment's own service roles: some migrations grant read access to them by name,
# so they exist here as roles nobody can log in as (no password, NOLOGIN) and stay unused.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -v pw="$EAGLE_DB_PASSWORD" <<'SQL'
create role eagle_app nologin;
create role eagleeye_owner login password :'pw';
grant eagle_app to eagleeye_owner;
create role upwork nologin;
create role fleetops nologin;
create role nova_eagleeye nologin;
create database eagleeye owner eagleeye_owner;
SQL
