CREATE TABLE IF NOT EXISTS commercial_offer_versions (
  product_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 1),
  active INTEGER NOT NULL CHECK (active IN (0,1)),
  plan_json TEXT,
  PRIMARY KEY (product_id, version),
  FOREIGN KEY (product_id, version) REFERENCES payment_package_prices(package_id, version)
);

CREATE INDEX IF NOT EXISTS generation_source_job ON generation_jobs(source_job_id) WHERE source_job_id IS NOT NULL;
