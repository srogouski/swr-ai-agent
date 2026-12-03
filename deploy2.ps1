# HOW TO RENAME THIS APP
# 1. Change $APP_NAME below to the new name
# 2. Go to AWS ECR console and create a new repository with the new name
#    https://console.aws.amazon.com/ecr
# 3. Run this deploy script once to build and push the image to the new ECR repo
# 4. Go to AWS ECS console and create a new cluster, task definition, and service
#    https://console.aws.amazon.com/ecs
# 5. Create an internal ALB and target group, then create a Route 53 CNAME record
# 6. Update the variables below with the new values
# NOTE: DynamoDB table name is separate - update DYNAMODB_TABLE env var in Task Definition if needed

$APP_NAME = "mcp-web"
$AWS_ACCOUNT = $env:AWS_ACCOUNT_ID   # your 12-digit AWS account ID
$REGION = "us-east-1"
$ECS_CLUSTER = "<your-ecs-cluster>"
$ECS_SERVICE = "<your-ecs-service>"
$TARGET_GROUP_ARN = $env:TARGET_GROUP_ARN
$APP_URL = "<your-app-url>"

# Login to ECR
Write-Host "Logging into ECR..."
aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin "$AWS_ACCOUNT.dkr.ecr.$REGION.amazonaws.com"
if ($LASTEXITCODE -ne 0) { Write-Error "ECR login failed"; exit 1 }

# Build and push image
Write-Host "Building Docker image..."
docker build -t $APP_NAME .
if ($LASTEXITCODE -ne 0) { Write-Error "Docker build failed"; exit 1 }

docker tag "${APP_NAME}:latest" "$AWS_ACCOUNT.dkr.ecr.$REGION.amazonaws.com/${APP_NAME}:latest"
docker push "$AWS_ACCOUNT.dkr.ecr.$REGION.amazonaws.com/${APP_NAME}:latest"
if ($LASTEXITCODE -ne 0) { Write-Error "Docker push failed"; exit 1 }

# Force ECS to redeploy with the new image
Write-Host "Triggering ECS redeployment..."
aws ecs update-service --cluster $ECS_CLUSTER --service $ECS_SERVICE --force-new-deployment --region $REGION
if ($LASTEXITCODE -ne 0) { Write-Error "ECS update failed"; exit 1 }

# Wait for new task to be running
Write-Host "Waiting for new task to start (this may take a few minutes)..."
aws ecs wait services-stable --cluster $ECS_CLUSTER --services $ECS_SERVICE --region $REGION
if ($LASTEXITCODE -ne 0) { Write-Error "ECS service did not stabilize"; exit 1 }

# NOTE: Target group registration is handled AUTOMATICALLY by ECS.
# The ECS service has the target group (your target group) attached via its
# load balancer configuration, so ECS registers the new task's IP and
# deregisters the old one on every deployment.
#
# A previous version of this script also did this manually (list-tasks +
# deregister-targets/register-targets). That raced with ECS's own
# registration and intermittently left a stale/dead IP in the target group,
# dropping HealthyHostCount to 0 and causing ALB connection-refused outages.
# The manual block was removed — ECS is the single owner of target registration.

Write-Host ""
Write-Host "Deployment complete! App available at $APP_URL"