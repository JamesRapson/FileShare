output "app_url" {
  description = "Public URL of the deployed application (custom domain when configured)."
  value       = local.base_url
}

output "oauth_redirect_uri" {
  description = "Add this exact URI to the Authorized redirect URIs of your Google OAuth client."
  value       = "${local.base_url}/auth/google/callback"
}

output "api_gateway_url" {
  description = "The underlying API Gateway URL (always available, even with a custom domain)."
  value       = "https://${aws_apigatewayv2_api.http.id}.execute-api.${var.aws_region}.amazonaws.com"
}

output "lambda_function_name" {
  value = aws_lambda_function.web.function_name
}

output "bucket_name" {
  value = var.bucket_name
}
