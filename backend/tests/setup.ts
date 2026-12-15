// Test database: set TEST_DATABASE_URL (a throwaway MySQL database). The tests wipe it.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'mysql://farm:farm@localhost:3306/farm_test';
process.env.JWT_SECRET = 'test-secret';
