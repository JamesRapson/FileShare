variable "aws_region" {
  description = "AWS region to deploy into."
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Name prefix for created resources."
  type        = string
  default     = "fileshareapp"
}

variable "bucket_name" {
  description = "Name of the S3 bucket the app manages. If create_bucket is true this bucket is created; otherwise it must already exist."
  type        = string
}

variable "create_bucket" {
  description = "Whether Terraform should create the S3 bucket (and its CORS config). Set false to use an existing bucket."
  type        = bool
  default     = true
}

variable "google_client_id" {
  description = "Google OAuth client ID."
  type        = string
}

variable "google_client_secret" {
  description = "Google OAuth client secret."
  type        = string
  sensitive   = true
}

variable "session_secret" {
  description = "Secret used to sign the session JWT cookie. Use a long random string."
  type        = string
  sensitive   = true
}

variable "allowed_domain" {
  description = "Optional: restrict sign-in to a single Google Workspace hosted domain (e.g. example.com)."
  type        = string
  default     = ""
}

variable "allowed_emails" {
  description = "Optional: comma-separated allow-list of exact email addresses permitted to sign in."
  type        = string
  default     = ""
}

variable "custom_domain" {
  description = "Optional custom domain for the app, e.g. fileshare.yallambee.net. Leave empty to use the default API Gateway URL."
  type        = string
  default     = ""
}

variable "certificate_arn" {
  description = "ARN of an existing ACM certificate (in the same region as the API) covering custom_domain. Required when custom_domain is set."
  type        = string
  default     = ""
}

variable "route53_zone_name" {
  description = "Route 53 hosted zone name that owns custom_domain (e.g. yallambee.net). If left empty, it is derived from custom_domain by dropping the first label."
  type        = string
  default     = ""
}

variable "lambda_memory_mb" {
  description = "Lambda memory size in MB."
  type        = number
  default     = 256
}

variable "lambda_timeout_seconds" {
  description = "Lambda timeout in seconds."
  type        = number
  default     = 30
}
