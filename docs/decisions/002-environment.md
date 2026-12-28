# Validate server settings without rejecting the host environment

The API and sync server share a Zod schema. Its input can include operating system
variables such as PATH and HOME, as well as settings intended for other services.
Strict rejection of every unknown key would prevent startup in ordinary shells.
The schema validates declared keys and strips unrelated keys from the returned object.
Server code should consume that parsed object. Errors report only invalid key names.

A misspelled optional key can therefore silently leave its default in effect.
Compare deployment settings against `.env.example` when changing configuration.
Required keys still fail validation when absent. This exception applies only to
the process environment. The strict validation requirement for external payloads remains.
