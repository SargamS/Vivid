// Loads the compiled app under plain Node, catching import errors a test runner would hide.
process.env.DATABASE_URL ??= 'postgres://unused@localhost:5432/unused';
await import('../dist/app.js');
console.log('Build loads.');
process.exit(0);
