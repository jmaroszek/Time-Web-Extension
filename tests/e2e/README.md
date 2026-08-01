# Browser test fixture

The browser suite starts isolated HTTP and HTTPS servers on random localhost ports. `localhost-cert.pem` and `localhost-key.pem` form a self-signed certificate generated solely for this test fixture; the key protects no service and must never be reused outside these tests.

The suite installs a package built from `dist/`, exercises only the local fixture, and deletes its temporary browser package after completion.

