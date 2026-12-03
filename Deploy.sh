# HOW TO RENAME THIS APP
# 1. Change $APP_NAME below to the new name
# 2. Go to AWS ECR console and create a new repository with the new name
#    https://console.aws.amazon.com/ecr
# 3. Run this deploy script once to build and push the image to the new ECR repo
# 4. Go to AWS App Runner console and create a new service
#    https://console.aws.amazon.com/apprunner
#    - Source: Container registry -> Amazon ECR
#    - Select the new ECR repo
#    - Copy all environment variables from the old service
#    - Use the same instance role: <your-instance-role>
#    - Set port to 3000, health check to HTTP on path /
# 5. Once the new service is running, update the --service-arn below with the new ARN
#    (found in App Runner -> your new service -> Service ARN)
# 6. Clean up old resources:
#    - Delete old ECR repository
#    - Delete old App Runner service
# NOTE: DynamoDB table name is separate - update DYNAMODB_TABLE env var in App Runner if needed

$APP_NAME = "mcp-web"
$AWS_ACCOUNT = $env:AWS_ACCOUNT_ID   # your 12-digit AWS account ID
$REGION = "us-east-1"

aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin "$AWS_ACCOUNT.dkr.ecr.$REGION.amazonaws.com"

docker build -t $APP_NAME .
docker tag "${APP_NAME}:latest" "$AWS_ACCOUNT.dkr.ecr.$REGION.amazonaws.com/${APP_NAME}:latest"
docker push "$AWS_ACCOUNT.dkr.ecr.$REGION.amazonaws.com/${APP_NAME}:latest"

# Trigger App Runner redeploy
# NOTE: Update this ARN when renaming the app (see step 5 above)
aws apprunner start-deployment --service-arn $env:APPRUNNER_SERVICE_ARN --region us-east-1
Write-Host "Deployment complete!"
